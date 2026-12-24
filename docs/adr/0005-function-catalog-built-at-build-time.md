# The function catalog is extracted from Oracle's docs at build time

The catalog is extracted from Oracle's public docs (16 category pages) during the build and shipped as static JSON, with a source URL and attribution on each entry. It is for internal distribution only. The extension never fetches these docs at runtime, which fits [0001](./0001-no-network-for-bml-knowledge.md).

Since 0.1.93 the build also merges a one-time copy of the signatures from CPQ's function API, which needs a login to a CPQ site. Its rules and examples are rewritten in our own words (except two one-line examples of Oracle that we show with a warning that they may be wrong), because the repository is public and the API is not. The extension still fetches nothing at runtime. The merge is described in [catalog-corrections.md](../catalog-corrections.md).
