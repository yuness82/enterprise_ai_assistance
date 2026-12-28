# Known Issues & Environment Notes

1. **Docker Daemon on Windows Host:** Local `docker compose` CLI checks on this Windows host may encounter `~/.docker/config.json` access restrictions; container orchestration should be verified on the target Linux server.
2. **Native `argon2` Prebuilds:** When `npm install` runs with `allowScripts` disabled, `CryptoService` automatically uses Node.js built-in `crypto.scrypt` (`$scrypt$...`) fallback for local development/testing while `argon2id` runs in Docker Linux builds.
3. **Offline LLM Weights:** `llm-server` and `embedding-server` require GGUF and BGE-M3 weights mounted in `./models` on the target host; in CI/local tests without mounted weights, deterministic fallback responses are used.
