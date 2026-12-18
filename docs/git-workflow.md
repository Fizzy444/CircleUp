# Git workflow

Protect main and establish shared develop. Create feature branches from develop and merge through pull requests with at least one non-author reviewer; main receives reviewed release PRs. Replace CODEOWNERS placeholders with actual usernames. Repository administrators should configure settings > branches/rulesets for main and develop: require PRs, code-owner review, at least one approval, dismiss stale approvals and block force pushes/deletions. These protections have not been enabled by Sprint 0.

Domain owners maintain their own migration directories; never edit merged migrations. Shared contract changes require affected service owner review. Coordinate changes to root configuration, generated files and the shared lockfile through a designated PR. Declare dependencies only in the consuming workspace; regenerate lockfile with pinned pnpm and include it in that PR. Rebase from develop before merging; do not regenerate contracts concurrently in separate PRs without coordination.

Member 1 owns Core and Notifications, including Core's eight module directories and consolidated migration history. The Sprint 0 consolidation is isolated on `codex/foundation-core-refactor` from develop. The baseline migration history remains in Git. Existing installations must follow the documented data migration plan before switching databases.
