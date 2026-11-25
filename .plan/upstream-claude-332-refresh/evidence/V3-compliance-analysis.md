# Compliance review — local end-user use and distribution caveats

Reviewed 2026-11-25 against https://code.claude.com/docs/en/legal-and-compliance and the current source.

## Relevant policy conditions

The page says running Claude Code in a product/service requires, unless otherwise agreed:

- The Claude Code binary must not be modified and must be installed/run as published.
- Customers may not remove, disable, or restrict built-in authentication methods.
- Customers may not pay for, resell, or intermediate Claude usage on end users' behalf.
- Each end user must authenticate with their own Anthropic API key, Claude subscription credentials, or supported third-party provider credentials.
- Claude Code/Anthropic names and logos may not be used as part of the customer's own product, feature, or company name or in a way that suggests endorsement.

The same page expressly says this does not prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription, including where a platform hosts Claude Code as described there.

## Code evidence

- `README.md` delegates login/logout to `claude auth login` / `claude auth logout` and says the extension does not read, copy, or store credentials.
- `src/claude-cli.ts` resolves and launches the installed/published Claude Code executable; it does not bundle or patch the binary.
- The extension is installed and run by the end user; it does not collect credentials, provision accounts, charge users, or resell usage.
- The subscription-only provider intentionally removes `ANTHROPIC_API_KEY` from child environments without mutating the user's environment, and rejects conflicting auth-token, proxy, Bedrock, Vertex, and Foundry overrides.
- The package is publicly distributed as `@timmyjl12/pi-claude-code`, and Pi requests are routed through the user's Claude Code subscription login.

## Verdict

**Local personal end-user execution:** no violated condition was identified under the policy's express exception for an end user signing into the unmodified published Claude Code binary with their own subscription. The user confirmed this is the intended use and asked the refresh to proceed.

**Public third-party distribution:** this review does not clear broader product/service distribution. The authentication restrictions, subscription routing, and `pi-claude-code` package/feature name need Anthropic guidance or agreement before representing public distribution as compliant. This refresh does not change those policies or behaviors.

This is a technical policy review, not legal advice. Material changes to hosting, credential handling, billing, naming, or binary distribution require re-review.
