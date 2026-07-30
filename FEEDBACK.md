# iExec Nox — Developer Feedback

**From:** The Umbra team (WTF Hackathon, DeFi / Aave track)
**Date:** July 2025
**Context:** We spent this hackathon building a confidential liquidation shield on top of Aave v3 using Nox as the privacy layer. This is feedback from actually doing that — not from reading the docs in a vacuum.

---

## The Good Stuff First

### The concept is genuinely compelling

I want to be clear about this upfront because the rest of this document is going to get critical: the core idea behind Nox is exactly what DeFi needs. On-chain confidentiality without ZK circuits, without forking everything, without asking protocols to rewrite their contracts — just a TEE layer that sits alongside existing infrastructure. That framing is correct and the problem it solves is real.

When we demoed the proxy contract on Etherscan and pointed at `encCollateral`, `encDebt`, `encHealthFactor` — all opaque 32-byte blobs — and said "this is a live Aave position and nobody can read it," that landed. People understood it immediately. The value proposition is clear in a way that a lot of privacy tech isn't.

### `Nox.sol` is well-structured once you find your footing

The library itself — the actual Solidity — is solid. The primitive set (arithmetic, comparisons, `select`, `safeSub`) covers what you need. The ACL model with `allow` / `allowThis` / `allowPublicDecryption` is clean once you understand the transient vs. persistent distinction. The decision to auto-grant transient access to the calling contract on every compute result is a good default that eliminates a whole class of "why won't my intermediate handle work" bugs.

The `validateInputProof` / `validateDecryptionProof` pattern — where the gateway signs over the handle and the contract verifies on-chain — is the right way to do this. We had one early draft where we were trying to pass a bool result directly from off-chain and just trust it. Reading `Compute.sol` and understanding why that's a footgun was genuinely useful.

### The Hardhat plugin works

We had real concerns going in about whether `nox-hardhat-plugin` would play nicely with Hardhat 3 (which uses ESM and a completely different config API than v2). It did. The network config extension for `nox: { noxComputeAddress, handleGatewayUrl }` slots in cleanly. No mysterious incompatibilities, no monkey-patching required.

---

## What Was Hard

### The docs lag behind the code by a significant margin

This is the biggest thing. The documentation describes a version of the library that doesn't always match what's installed. We ran into this immediately on two points that would have blocked us completely if we hadn't gone straight to the source:

**Comparison overloads.** The docs (and several examples we found) show comparisons like `Nox.lt(encValue, plaintextUint)` — comparing an encrypted value against a plaintext constant directly. That overload does not exist in `nox-protocol-contracts v0.2.4`. All comparisons require `(euintN, euintN)`. We only found this by reading `Nox.sol L618-776` directly. The fix is one line — `Nox.toEuint256(THRESHOLD)` in the constructor — but it's the kind of thing that makes you feel like you're building against documentation for a different version of the library.

**Decryption flow.** The documentation is vague about whether `Nox.publicDecrypt` takes a `bool result` parameter alongside the proof, or derives the result from the proof. It's the latter — the gateway returns a 65-byte EIP-712 signature and the decrypted result concatenated, and `validateDecryptionProof` verifies and unpacks it. No `bool` parameter. Again, we got there by reading `Compute.sol L97-112`. Not ideal for a hackathon where you're trying to move fast.

In both cases the source code was clear and well-commented. The problem is that the source code shouldn't be the primary documentation during a time-constrained build.

### The async model needs a dedicated explainer page

Nox's execution model — handles return synchronously, values resolve asynchronously after TEE evaluation — is unusual enough that it needs its own documentation page, not a footnote. We had to figure out the following things that aren't well-documented anywhere:

- Intermediate handles within a single transaction have transient ACL and don't need explicit `allowThis()`. Handles that are stored in storage and used in a *future* transaction do. The distinction is critical and easy to get wrong.
- `Nox.isInitialized(handle)` returning `false` for a `bytes32(0)` handle does NOT mean operations on it will revert. `_resolveUndefinedHandle` silently promotes it to a typed zero before the operation runs. `Nox.div` of anything by encrypted zero returns encrypted `MAX_UINT256`, not a panic. These are sensible choices but they're not documented and they change how you reason about guard conditions.
- The race condition between `_updateHealthFactor()` and `submitLiquidatableResult()` — where a new `encIsLiquidatable` handle overwrites the old one mid-flight — has to be handled by the keeper bot with retry logic. This took us longer to reason about than it should have because there was no existing example of the pattern.

A single page titled "How Nox handles work: synchronous vs. asynchronous, transient vs. persistent ACL" would have cut maybe four hours off our build time.

### `@iexec-nox/handle` API is unstable and under-documented

The JS SDK is on `v0.1.0-beta.13`. The API surface has changed across versions and the documentation doesn't always reflect what's actually exported. We ended up reading `node_modules/@iexec-nox/handle/dist/esm/index.d.ts` directly — the type definitions were more reliable than the docs.

The factory pattern (`createViemHandleClient`, `createEthersHandleClient`) is a reasonable design but we couldn't find a single complete end-to-end example showing: encrypt an input → submit a tx → read the handle back → request a decryption proof → verify on-chain. That full loop is what every Nox application needs to implement and it should be a featured example in the docs, not something you reconstruct from fragments.

### NoxCompute addresses need to be in the official docs, not just the source

We found the NoxCompute addresses (Hardhat local, Arbitrum Sepolia, Ethereum Sepolia) by reading `Nox.sol L27-41`. They're not in the "deployed contracts" section of the documentation, or at least not prominently. For a developer trying to verify they're pointed at the right contract, having to grep the source is annoying.

---

## Concrete Asks

These are the changes that would have the most impact for the next team that builds on this:

1. **Pin doc versions to package versions.** If the docs describe `v0.2.x` behavior, say so explicitly and keep them in sync. A mismatch between docs and code is more disorienting than sparse docs.

2. **Add a "How handles work" explainer.** Cover: synchronous handle return vs. async value resolution, transient vs. persistent ACL, what happens to uninitialized handles, the arithmetic behavior on edge cases (div-by-zero → MAX_UINT256, etc.). One page, probably 800 words, would save hours.

3. **Ship one complete end-to-end example** — encrypt input in the browser → tx → handle stored → keeper reads handle → requests gateway proof → submits on-chain → result verified. A single reference implementation covering that loop is worth more than ten partial code snippets.

4. **Surface the NoxCompute addresses in a dedicated "Deployed Contracts" doc section** rather than leaving them only in the source.

5. **Add a beta changelog to `@iexec-nox/handle`.** We couldn't tell which parts of the API were stable vs. in flux. Even a rough "as of v0.1.0-beta.13, the public API is X" would help.

---

## Overall

We shipped a working confidential Aave position wrapper with encrypted health factor computation and a proof-verified liquidation flag during a hackathon. That's a real result and the Nox Protocol made it possible — no other available tool lets you do encrypted on-chain arithmetic this cleanly without forking the protocol you're composing with.

The friction we hit wasn't with the core design. It was almost entirely documentation and API stability. The fundamentals are sound. The developer experience just needs the same attention the protocol design has already received.

We'd build on Nox again. We'd tell other teams to build on it. We'd just warn them to read the source first.
