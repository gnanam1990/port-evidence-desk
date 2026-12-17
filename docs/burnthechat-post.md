# Burn The Chat post draft: Demurrage desk

Status: draft. Nothing is posted yet. Fill in the video link and the teammates, then post by hand.

## Post

- **Name:** Demurrage desk (Port Evidence Desk + Ask the desk)
- **One-liner:** Ask "is this demurrage bill right?" and get a screen, not a chat reply. OpenUI picks the components, and the desk's own tariff engine supplies every day, rate and rupee.
- **Track:** Application
- **Repo:** https://github.com/gnanam1990/port-evidence-desk
- **Video:** [VIDEO LINK: add after recording]
- **Team:** [TEAMMATES: name and tag each teammate here, or write "solo"]

**OpenUI does:** for each question, OpenUI Lang chooses and orders the answer components: bill against tariff, day ledger, gate evidence, open gaps, a dispute draft, disputed against recovered. Each component holds only references. The browser fills in figures the desk already computed. The model cannot approve, export, pay, fill a gap or call money recovered. Its only buttons scroll to the right section of the case page. Without a key, replay mode streams the same screens from code.

## 1-minute video script

All data is synthetic (demo invoice INV-7741). Run `npm run seed:scene`, then `npm run dev`, then sign in as `aisha`.

| Time | On screen | Voice-over |
|---|---|---|
| 0–5 s | Case INV-7741 header: INR 3,000 billed | "Terminals bill demurrage by the day. Checking one bill against the tariff takes an analyst an hour." |
| 5–17 s | Click **"Is demurrage bill INV-7741 right?"**. `InvoiceVsTariff` and `DayLedger` stream in | "Ask the desk. OpenUI picks the screen: the bill against the pinned tariff, then every day, free or chargeable. The gate-out date is unknown, so it shows a range, INR 0 to 1,000 too much." |
| 17–29 s | Click **"What gate evidence do we have?"**. `GateEvidence` and `OpenGaps` | "A different question gets a different screen. We have the discharge record. The gate-out record is missing, and the desk shows what is at stake." |
| 29–39 s | Click **"What is still missing?"**. `OpenGaps` first | "What's missing comes first. The panel never fills a gap or picks between records. People do that on the case page." |
| 39–49 s | Click **"Prepare the dispute"**. `ClaimDraft` and `RecoveredVsDisputed`. Click **Go to the claim package**; the page scrolls | "Prepare the dispute gives a draft only. It can't approve or export. Its one button just scrolls to the claim section. Disputed is not recovered: only a carrier credit counts." |
| 49–55 s | Zoom on the badges "Replay · code-built screen" and "demo data · synthetic" | "No key needed: replay mode streams the same screens. Live mode swaps in a model, and the desk validates every program before it shows." |
| 55–60 s | Repo URL | "Port Evidence Desk on GitHub. OpenUI picks the screen; the desk does the math." |

## Before posting (from the integration plan, section 4.7)

- [x] OpenUI does real work: the four demo questions give four different screens (test `M09 route`).
- [x] Replay mode works without a key.
- [x] Every number traces back to a fact (`caseDetail()` / `recomputeCase()`). Test `M09 facts` checks the casebook shows the same money strings.
- [x] No secrets in the repo or the client bundle.
- [x] The README has run steps, says what OpenUI does, and has an honest limits section.
- [ ] Video recorded with synthetic data.
- [ ] Owner OK for the post itself.
