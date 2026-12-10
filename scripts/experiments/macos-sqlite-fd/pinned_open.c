/* EXPERIMENT ONLY: process-global SQLite syscall hook. Do not use in production.
 * This probes the already-loaded SQLite instance via its extension API table.
 * It does not guard journal files, subsequent reopens, or extension conflicts.
 */
#include <sqlite3ext.h>
#include <fcntl.h>
#include <limits.h>
#include <stdio.h>
#include <string.h>
#include <sys/types.h>
#include <unistd.h>

/* The macOS SDK forces SQLITE_OMIT_LOAD_EXTENSION in its header even when the
 * embedded Python SQLite supports extensions. Use its API table explicitly,
 * rather than resolving symbols from a different system SQLite library. */
static const sqlite3_api_routines *api;
static int (*system_open)(const char *, int, mode_t);
static _Thread_local int pinned_fd = -1;
static _Thread_local int hits = 0;
static _Thread_local char target[PATH_MAX];

static int guarded_open(const char *name, int flags, mode_t mode) {
  if (pinned_fd >= 0 && name && strcmp(name, target) == 0) {
    char descriptor_path[64];
    ++hits;
    snprintf(descriptor_path, sizeof(descriptor_path), "/dev/fd/%d", pinned_fd);
    return system_open(descriptor_path, flags & ~(O_CREAT | O_EXCL | O_TRUNC | O_NOFOLLOW), mode);
  }
  return system_open(name, flags, mode);
}

static void arm(sqlite3_context *context, int argc, sqlite3_value **argv) {
  (void)argc;
  const unsigned char *name = api->value_text(argv[1]);
  int fd = api->value_int(argv[0]);
  if (!name || fd < 0 || strlen((const char *)name) >= sizeof(target)) {
    api->result_error(context, "invalid experimental guard", -1);
    return;
  }
  strcpy(target, (const char *)name);
  pinned_fd = fd;
  hits = 0;
  api->result_int(context, 1);
}

static void disarm(sqlite3_context *context, int argc, sqlite3_value **argv) {
  (void)argc; (void)argv;
  int observed = hits;
  pinned_fd = -1;
  hits = 0;
  target[0] = 0;
  api->result_int(context, observed);
}

int sqlite3_swarmpoc_init(sqlite3 *db, char **error, const sqlite3_api_routines *extension_api) {
  (void)error;
  api = extension_api;
  sqlite3_vfs *vfs = api->vfs_find(NULL);
  if (!vfs || vfs->iVersion < 3 || !vfs->xGetSystemCall || !vfs->xSetSystemCall) return SQLITE_ERROR;
  system_open = (int (*)(const char *, int, mode_t))vfs->xGetSystemCall(vfs, "open");
  if (!system_open || vfs->xSetSystemCall(vfs, "open", (sqlite3_syscall_ptr)guarded_open) != SQLITE_OK) return SQLITE_ERROR;
  if (api->create_function(db, "swarm_arm", 2, SQLITE_UTF8, 0, arm, 0, 0) != SQLITE_OK) return SQLITE_ERROR;
  if (api->create_function(db, "swarm_disarm", 0, SQLITE_UTF8, 0, disarm, 0, 0) != SQLITE_OK) return SQLITE_ERROR;
  return SQLITE_OK_LOAD_PERMANENTLY;
}
