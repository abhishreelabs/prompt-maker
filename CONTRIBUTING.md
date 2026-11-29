# Contributing to Prompt Maker

Thank you for your interest in contributing to Prompt Maker! We welcome contributions to expand dynamic domain safeguards, improve prompt blueprints, and enhance developer tooling.

## 🌟 Ways to Contribute

1. **Add Dynamic Safeguards**: Add rules for new frameworks (e.g., Rust, Go, SvelteKit, Flutter, Android, iOS).
2. **Improve Heuristics**: Refine clarity scoring, defect detection, and edge-case injection in `src/engine/offlineEnhancer.ts`.
3. **Expand Secret Scrubbing**: Add regex patterns for emerging cloud/API credential formats in `src/engine/secretScrubber.ts`.
4. **Improve MCP Server**: Add new MCP tool capabilities or resources.

---

## 🛠️ Local Development Setup

```bash
# 1. Clone the repository
git clone https://github.com/abhishreelabs/prompt-maker.git
cd prompt-maker

# 2. Install dependencies
npm install

# 3. Start local development server
npm run dev

# 4. Run tests
npm test
```

---

## 🧠 Adding a New Dynamic Safeguard

Dynamic safeguards are defined in [`src/engine/offlineEnhancer.ts`](src/engine/offlineEnhancer.ts).

Each safeguard provides:
- **`matcher`**: A RegExp trigger matching domain keywords.
- **`instructions`**: Specific implementation constraints (e.g. idempotency, memory limits).
- **`edgeCases`**: Defensive boundary conditions to include.
- **`constraints`**: Architectural invariants (e.g. non-root containers, timing-safe equality).
- **`improvementText`**: A short badge summary explaining what was hardened.

Example:
```ts
{
  matcher: /\b(redis|cache|memcached)\b/i,
  instructions: [
    'Enforce TTL expiration on all cache keys to prevent memory saturation.',
    'Implement cache-stampede mitigation with probabilistic early expiration or mutex locks.'
  ],
  edgeCases: [
    'Cache misses during cold start or database maintenance.',
    'Serialization/deserialization failures on corrupted cache records.'
  ],
  improvementText: 'Injected cache-stampede mitigation and TTL safety guarantees'
}
```

---

## 🧪 Testing Guidelines

Before opening a PR, ensure all tests pass:

```bash
# Build CLI & MCP binaries and run all test suites
npm test
```

Add unit tests for any new heuristics or scrubbers in `tests/`.

---

## 📜 Pull Request Guidelines

1. Create a descriptive feature branch (`git checkout -b feat/add-redis-safeguard`).
2. Commit with conventional commit messages (`feat: ...`, `fix: ...`, `docs: ...`).
3. Ensure all tests and type checks pass cleanly (`npm test`).
4. Submit your pull request against the `main` branch.
