# DOC SEARCH — Dependency & Supply-Chain Security Report

**Audit Command Executed:** `corepack pnpm audit --prod`
**Manifest Audited:** Root & workspace [pnpm-lock.yaml](file:///D:/DOC%20SEARCH/pnpm-lock.yaml), [package.json](file:///D:/DOC%20SEARCH/package.json), [tooling/eslint/package.json](file:///D:/DOC%20SEARCH/tooling/eslint/package.json)

---

## 1. Production Dependency Audit Summary (Before vs. After Remediation)

| Severity | Baseline Production Audit (`pnpm audit --prod`) | Post-Remediation Audit (`corepack pnpm audit --prod`) | Status |
|---|---|---|---|
| **Critical** | `0` | **`0`** | Clean |
| **High** | `4` | **`2`** | 2 transitive tooling Highs eliminated (`tooling/eslint`); 2 major-version-gated Highs remain with verified usage mitigations |
| **Moderate** | `3` | **`0`** | Clean |
| **Low** | `0` | **`0`** | Clean |
| **Total Advisories** | **7** | **2** | **-71.4% advisory reduction** |

---

## 2. Supply-Chain Remediation Applied

1. **`tooling/eslint/package.json` Dev-Dependency Separation (`VULN-L03`):**
   - `@typescript-eslint/eslint-plugin`, `@typescript-eslint/parser`, `@eslint/js`, `eslint-plugin-react`, `eslint-plugin-react-hooks`, and `eslint-plugin-react-refresh` were previously declared under `dependencies` instead of `devDependencies`, pulling static lint analyzers and vulnerable transitive packages into the production audit surface.
   - Moving them to `devDependencies` and updating `pnpm-lock.yaml` eliminated **5 advisories** (2 High, 3 Moderate) from the production runtime dependency tree.

---

## 3. Residual Advisories & Mitigating Controls

Only **2 High** advisories remain in `corepack pnpm audit --prod`, both requiring breaking major-version framework migrations:

| Package & Version | Advisory ID | Vulnerable Pattern / Scope | Patched Version | Verification & Mitigation Status |
|---|---|---|---|---|
| **`drizzle-orm@0.38.4`** | `GHSA-gpj5-g38j-94v9` | Improperly escaped SQL identifiers (`sql.identifier()`) | `>=0.45.2` (breaking upgrade) | **Mitigated at usage layer:** Repository-wide static scan confirmed **`0` invocations of `sql.identifier()`** across `apps/` and `packages/`. All dynamic SQL uses parameterized Drizzle query builders or tagged `sql\`...\`` bindings. Track `drizzle-orm` `0.45+` upgrade in dedicated DB sprint with full schema regression suite. |
| **`zod@3.25.76`** | `GHSA-mrhx-c7xc-m3w5` | Memory exhaustion validating oversized constrained collections | `>=4.6.6` (Zod v4 breaking major bump) | **Mitigated at transport layer:** Fastify enforces `bodyLimit: 10 * 1024 * 1024` (10 MB ceiling) and strict rate limits before payload parsing. Plan dedicated `zod` v4 migration across `@docsearch/api-contracts`, `@docsearch/auth`, `@docsearch/shared-core`, and `apps/api-gateway`. |

---

## 4. Build & Frontend Supply-Chain Checks

- **Source Map Isolation (`dist/bundle` across frontend portals):** Verified **`0` `.map` files** emitted in production Vite bundles (`company-platform`, `partner-platform`, `patient-app`, `landing-page`) and **`0` leaked API keys or secret strings** in built JS artifacts.
- **Chunk Size Check:** Maximum production frontend chunk sizes observed in Vite build: `company-platform` (`492.01 kB`), `partner-platform` (`535.24 kB`), `landing-page` (`389.99 kB`) — all below the `600 kB` threshold.
- **GitHub Actions Workflows:** Repository contains 6 workflow files under `.github/workflows/` (`ci.yml`, `deploy.yml`, `security.yml`, etc.); lockfile integrity enforced cleanly.
