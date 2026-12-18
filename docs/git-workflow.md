# Git workflow

`develop` is the default branch and the target for every pull request. Create feature branches from `develop` and merge through pull requests with at least one non-author reviewer. `main` is reserved for stable release snapshots maintained by repository administrators. Replace CODEOWNERS placeholders with actual usernames before requiring code-owner approval. Repository administrators should require pull requests and at least one approval on `develop`, dismiss stale approvals, and protect both branches from force pushes and deletion.

Domain owners maintain their own migration directories; never edit merged migrations. Shared contract changes require affected service owner review. Coordinate changes to root configuration, generated files and the shared lockfile through a designated PR. Declare dependencies only in the consuming workspace; regenerate lockfile with pinned pnpm and include it in that PR. Rebase from develop before merging; do not regenerate contracts concurrently in separate PRs without coordination.

Member 1 owns Core and Notifications, including Core's eight module directories and consolidated migration history. The Sprint 0 consolidation and baseline migration history remain in Git. Existing installations must follow the documented data migration plan before switching databases.
