"""Isolated macOS SQLite experiment. Never loads into Lastbrowser's process."""
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote
import argparse
import multiprocessing
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile


def load_probe(library, *, shared=False):
    control = sqlite3.connect(':memory:', check_same_thread=not shared)
    control.enable_load_extension(True)
    try:
        control.load_extension(str(library))
    finally:
        control.enable_load_extension(False)
    return control


def pinned_connect(control, directory, *, read_only=False):
    dfd = os.open(directory, os.O_RDONLY)
    fd = os.open(Path(directory) / 'swarm.sqlite', os.O_RDONLY if read_only else os.O_RDWR)
    stat = os.fstat(dfd)
    name = f'/.vol/{stat.st_dev}/{stat.st_ino}/swarm.sqlite'
    control.execute('select swarm_arm(?, ?)', (fd, name))
    try:
        connection = sqlite3.connect(f'file:{quote(name)}?mode=ro' if read_only else name,
                                     uri=read_only, timeout=30)
    finally:
        hits = control.execute('select swarm_disarm()').fetchone()[0]
        os.close(fd)
        os.close(dfd)
    if hits < 1:
        connection.close()
        raise AssertionError('SQLite did not use the experimental guarded open')
    return connection


def process_worker(args):
    library, directory, worker = args
    control = load_probe(library)
    con = pinned_connect(control, directory)
    for item in range(40):
        con.execute('insert into work values (?, ?)', (worker, item))
        con.commit()
    con.close()
    control.close()


def crash_worker(library, directory):
    control = load_probe(library)
    con = pinned_connect(control, directory)
    con.execute('begin immediate')
    con.execute('insert into work values (?, ?)', (999, 999))
    os._exit(0)  # Simulate termination before commit; subprocess owns this connection.


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compiler', help='Clang path; defaults to Command Line Tools')
    parser.add_argument('--sdk', default='/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk')
    args = parser.parse_args()
    if sys.platform != 'darwin':
        raise SystemExit('This experiment requires macOS.')
    compiler = args.compiler or ('/Library/Developer/CommandLineTools/usr/bin/clang'
                                if Path('/Library/Developer/CommandLineTools/usr/bin/clang').is_file()
                                else shutil.which('clang'))
    if not compiler:
        raise SystemExit('Clang not found.')
    with tempfile.TemporaryDirectory(prefix='lastbrowser-sqlite-experiment-') as tmp:
        root = Path(tmp)
        library = root / 'swarmpoc.dylib'
        source = Path(__file__).with_name('pinned_open.c')
        subprocess.run([compiler, '-dynamiclib', '-fPIC', '-undefined', 'dynamic_lookup',
                        '-isysroot', args.sdk, '-Wno-nullability-completeness',
                        str(source), '-o', str(library)], check=True)
        directory = root / 'project'
        directory.mkdir()
        db = directory / 'swarm.sqlite'
        foreign = root / 'foreign.sqlite'
        for path, value in ((db, 'trusted'), (foreign, 'foreign')):
            con = sqlite3.connect(path)
            con.execute('create table marker(value text)')
            con.execute('insert into marker values (?)', (value,))
            con.commit()
            con.close()
        control = load_probe(library, shared=True)
        dfd = os.open(directory, os.O_RDONLY)
        fd = os.open(db, os.O_RDWR)
        st = os.fstat(dfd)
        name = f'/.vol/{st.st_dev}/{st.st_ino}/swarm.sqlite'
        saved = directory / 'saved.sqlite'
        os.rename(db, saved)
        os.link(foreign, db)
        control.execute('select swarm_arm(?, ?)', (fd, name))
        try:
            con = sqlite3.connect(name)
        finally:
            hits = control.execute('select swarm_disarm()').fetchone()[0]
            os.unlink(db)
            os.rename(saved, db)
            os.close(fd)
            os.close(dfd)
        assert hits >= 1 and con.execute('select value from marker').fetchone()[0] == 'trusted'
        assert con.execute('pragma journal_mode=WAL').fetchone()[0] == 'wal'
        con.execute('create table work(worker integer, item integer, primary key(worker,item))')
        con.commit()
        print('PASS: swap-back reads pinned file; WAL enabled')
        readonly = pinned_connect(control, directory, read_only=True)
        assert readonly.execute('select value from marker').fetchone()[0] == 'trusted'
        readonly.close()
        print('PASS: read-only connection')

        def thread_worker(worker):
            connection = pinned_connect(control, directory)
            for item in range(50):
                connection.execute('insert into work values (?, ?)', (worker, item))
                connection.commit()
            connection.close()

        with ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(thread_worker, range(6)))
        assert con.execute('select count(*) from work').fetchone()[0] == 300
        print('PASS: six threads committed 300 WAL transactions')
        ctx = multiprocessing.get_context('spawn')
        with ProcessPoolExecutor(max_workers=4, mp_context=ctx) as pool:
            list(pool.map(process_worker, [(library, directory, i + 10) for i in range(4)]))
        assert con.execute('select count(*) from work').fetchone()[0] == 460
        print('PASS: four processes committed 160 WAL transactions')
        child = ctx.Process(target=crash_worker, args=(library, directory))
        child.start()
        child.join(30)
        if child.is_alive():
            child.terminate()
            child.join()
            raise AssertionError('crash fixture timed out')
        assert child.exitcode == 0
        assert con.execute('select count(*) from work where worker=999').fetchone()[0] == 0
        assert con.execute('pragma integrity_check').fetchone()[0] == 'ok'
        print('PASS: uncommitted transaction rolled back after process exit')
        con.close()
        control.close()


if __name__ == '__main__':
    run()
