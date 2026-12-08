/**
 * Phase A migration hooks (interfaces / stubs).
 * Full Space / Password vault migration is Phase B.
 */

export type LegacyVaultSource =
  | { type: 'password-vault-v1'; profileId: string }
  | { type: 'space-key-envelope-v1'; spaceId: string }
  | { type: 'sidekick-env-plaintext'; providerId: string };

export type MigrationPlan = {
  source: LegacyVaultSource;
  targetKind: 'password' | 'space' | 'provider';
  status: 'pending' | 'migrated' | 'deferred-phase-b';
};

/** Phase A: announce deferred migrations; do not rewrite legacy stores yet. */
export function planLegacyMigrations(sources: LegacyVaultSource[]): MigrationPlan[] {
  return sources.map(source => ({
    source,
    targetKind:
      source.type === 'password-vault-v1' ? 'password'
        : source.type === 'space-key-envelope-v1' ? 'space'
          : 'provider',
    status: source.type === 'sidekick-env-plaintext' ? 'pending' : 'deferred-phase-b'
  }));
}

export type MigrationHooks = {
  /** Phase B: re-seal password-vault safeStorage envelopes as LBV2. */
  migratePasswordVault?: (profileId: string) => Promise<{ migrated: number }>;
  /** Phase B: re-seal space-key-envelope v1 as LBV2. */
  migrateSpaceEnvelope?: (spaceId: string) => Promise<{ migrated: boolean }>;
  /** Phase A+: move plaintext provider env keys into LBV2 (started in provider-keys path). */
  migrateProviderPlaintext?: (providerId: string) => Promise<{ vaultRef: string }>;
};

export const phaseAMigrationHooks: MigrationHooks = {
  // Intentionally unimplemented stubs — Phase B fills these in.
};
