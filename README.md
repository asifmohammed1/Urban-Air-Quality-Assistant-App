# ClearHearth — Urban Air Quality & Winter Smog Assistant

ClearHearth is a GenAI-powered environmental health and low-emission lifestyle assistant built to help **families and vulnerable households** navigate severe winter smog and urban air pollution.

- **Live Demo:** https://urban-air-quality-assistant-app.vercel.app/
- **GitHub Repository:** https://github.com/asifmohammed1/Urban-Air-Quality-Assistant-App

---

## 1. Chosen Challenge Vertical & Persona

- **Vertical:** **Families & Vulnerable Households** (parents with young children, older adults 65+, and individuals with asthma or cardiovascular sensitivity).
- **Problem Addressed:** Winter temperature inversions trap fine particulate matter ($\text{PM}_{2.5}$) and nitrogen dioxide ($\text{NO}_2$) close to street level—turning morning school runs, evening commutes, and indoor cooking/heating into concentrated health hazards. Families often receive raw AQI numbers without actionable timing, indoor filtration math, or visibility into how shifting daily habits directly lowers both their exposure and neighborhood emissions.

---

## 2. System Architecture

```mermaid
flowchart LR
  subgraph Client["React 19 + Vite SPA (src/components, src/hooks)"]
    UI["Dashboard & Impact Simulator"]
    MAP["Google Map / Spatial Radar"]
    TTS["Audio Briefing & Share Alert"]
  end

  subgraph Server["Express + Vercel API (src/server, api/index.ts)"]
    APP["appFactory (Security Headers + JSON Guard)"]
    ROUTES["routes (Zod Validation + Rate Limiter)"]
    MAPS["src/server/maps/* (AQ, Weather, Places, Geocode)"]
    GEMINI["geminiService (Structured Plan, Grounding, TTS)"]
    CACHE["Bounded LRU TtlCache"]
  end

  subgraph External["Cloud & Open Telemetry Providers"]
    GMP["Google Maps Platform (AQ, Weather, Places, Routes, Geocode)"]
    GENAI["Gemini API (gemini-4-hydrogen & TTS)"]
    OPEN["Open-Meteo CAMS + Overpass + Nominatim Fallback"]
  end

  UI & MAP & TTS --> APP --> ROUTES
  ROUTES --> MAPS & GEMINI
  MAPS --> CACHE
  MAPS --> GMP
  MAPS -. automatic fallback .-> OPEN
  GEMINI --> GENAI
```

---

## 3. Approach & Decision Logic

ClearHearth combines a **deterministic environmental & emission engine** (`src/shared/airQualityModel.ts`) with **live Google Maps Platform telemetry** and **Gemini GenAI synthesis** (`src/server/geminiService.ts`):

1. **Winter Thermal Inversion Diagnostic (`assessWinterInversionRisk`)**
   - Combines real-time wind speed, sea-level barometric pressure, ambient temperature, relative humidity, and $\text{PM}_{2.5}$ concentration to score stagnation risk (`0–100` / `Low` to `Severe`).
   - Explains *why* smog is pooling (e.g., stagnant winds $< 6\text{ km/h}$ under high pressure $\ge 1022\text{ hPa}$ and cold air).
2. **24-Hour Clean-Window Detection (`analyzeForecastWindows`)**
   - Scans the next 24 hourly Air Quality and Weather forecasts to locate the **Cleanest Outdoor Window** (optimal consecutive 2-hour block) and **Peak Smog Trap Window**, enabling families to schedule errands, stroller walks, and brief cross-ventilation safely.
3. **Direct Choice Impact Engine (`calculateChoiceImpact`)**
   - Quantifies the immediate impact of household choices using EPA/WHO emission factors and indoor infiltration/CADR reduction ratios:
     - **Tailpipe Emissions Avoided:** Daily $\text{CO}_{2}\text{e}$ (g/day) and $\text{NO}_x$ (g/day) avoided by swapping cold-start car trips for public transit or walking.
     - **Indoor $\text{PM}_{2.5}$ Reduction:** Estimated indoor $\mu\text{g/m}^3$ and `%` drop from timed ventilation + HEPA or DIY MERV-13 box-fan filtration + zero-combustion cooking/heating.
     - **Peak Inhaled Particulate Cut:** Cumulative exposure reduction (`%`) from off-peak scheduling and properly fitted N95/FFP2 masks.
4. **Tailored GenAI Guidance (`gemini-4-hydrogen`)**
   - Generates structured, Zod-validated JSON recommendations (`Daily Routines`, `Indoor Air Hacks`, `Sustainable Swaps`, and `Community Action`) tailored to the family's home size ($\text{m}^2$), heating/cooking fuel, commute distance, and sensitive household members.

---

## 4. Google Services Integrated

ClearHearth integrates **7 Google services** across server-side orchestration and the interactive React client:

| Google Service | How It Is Used |
| :--- | :--- |
| **Gemini API (`gemini-4-hydrogen`)** | Generates structured JSON household routines, indoor hacks, and sustainable swaps grounded in live telemetry. |
| **Gemini Search Grounding (`googleSearch`)** | Answers real-time community questions on local winter smog alerts, school outdoor-recess policies, and mask standards with clickable web citations. |
| **Gemini Maps Grounding (`googleMaps`)** | Recommends nearby indoor clean-air sanctuaries and transit alternatives with direct Google Maps grounding links. |
| **Gemini Text-to-Speech (`gemini-3.8-flash-lite-tts`)** | Synthesizes accessible WAV audio briefings (`audio/wav`) with WebVTT transcript captions for seniors, caregivers, and visually impaired users. |
| **Google Maps Air Quality API** | Fetches `currentConditions` (UAQI, Local AQI, $\text{PM}_{2.5}$, $\text{PM}_{10}$, $\text{NO}_2$, $\text{O}_3$, $\text{CO}$, $\text{SO}_2$, health recommendations), `forecast` (24-hour trajectory), and `US_AQI` heatmap tile overlays. |
| **Google Maps Weather API** | Supplies current and 24-hour hourly temperature, wind speed, humidity, and barometric pressure to drive the Winter Inversion Diagnostic. |
| **Google Maps JS, Places (New), Routes & Geocoding v4** | Renders the interactive `@vis.gl/react-google-maps` map (`AdvancedMarker` + `InfoWindow`), session-tokenized `AutocompleteSuggestion` search, `places:searchNearby` indoor shelter discovery, Geocoding v4 forward/reverse lookup, and `Route.computeRoutes` Transit vs. Walking vs. Driving comparisons. |

---

## 5. How the Solution Works

1. **Location & Persona Context:** Users default to **Hyderabad, IN** and can switch instantaneously via a **Random Location** selector (12 global winter-smog cities), featured quick-switch tabs (Hyderabad, New Delhi, Salt Lake City, Milan, London, Fairbanks), address search, browser geolocation, or Places API (New) autocomplete. Households customize their **Household Profile** (children, seniors, asthma sensitivity, commute mode/km, home area, heating fuel, filtration) and can copy a one-click **Family Alert** summary for neighborhood or parent chats.
2. **Resilient Unified Telemetry Pipeline (`/api/environment`):** The Express/Vercel backend validates coordinates with Zod, checks bounded-memory TTL caches, and queries Google Maps Platform Air Quality, Weather, Places Nearby, and Geocoding v4 in parallel—automatically falling back to live **Open-Meteo CAMS Air Quality**, **Open-Meteo Weather**, **Open-Meteo Geocoding**, **Nominatim**, and **OpenStreetMap Overpass** endpoints whenever a Maps API key is unconfigured or restricted.
3. **Personalized GenAI & Audio Briefing (`/api/advisor/plan`, `/api/advisor/tts`, `/api/advisor/ask`):** Gemini generates the household-specific plan, answers grounded policy/sanctuary questions rendered through an XSS-safe React Markdown renderer, and produces playable WAV audio summaries.
4. **Interactive Neighborhood Action & Spatial Fallback:** Families toggle choices in the **Direct Impact Simulator**, inspect nearby filtered indoor spaces (libraries, museums, pharmacies, transit stations) on either the interactive Google Map with AQI Heatmap & Routes comparison or the zero-key **Spatial Sanctuary Radar**, and quantify low-emission commute savings.

---

## 6. Engineering Quality, Security, Efficiency, Testing & Accessibility

- **Code Quality:** Strictly typed (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`, `noFallthroughCasesInSwitch`), linted with ESLint (`typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`), formatted with Prettier + EditorConfig, verified via GitHub Actions CI (`.github/workflows/ci.yml`), and modularized across `src/shared/`, `src/server/maps/`, `src/hooks/`, and reusable `src/components/ui/` primitives (`ErrorBoundary`, `FormField`, `SelectField`, `SafeMarkdown`, `AccessibleTabs`, `SectionCard`, `ExternalLinkAnchor`).
- **Security:** All Gemini and Google Maps REST calls run server-side; strict shared `zod` schema validation on every endpoint, Gemini JSON output, and persisted `localStorage` profile; Express hardening (`x-powered-by` disabled, `trust proxy`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies`, `Cross-Origin-Resource-Policy`, `256kb` JSON limit, malformed-JSON `400` handler, JSON `404` handler); bounded-memory per-IP rate limiting; `sanitizeExternalUrl` protocol validation (`http:`/`https:` only); zero `dangerouslySetInnerHTML`; zero hardcoded secrets.
- **Efficiency:** Bounded-memory LRU TTL caches (`src/server/cache.ts`); composed `AbortController` + timeout cancellation on every fetch; debounced Place Autocomplete with `AutocompleteSessionToken`; minimal `X-Goog-FieldMask` headers on Places/Geocoding requests.
- **Testing:** Automated Vitest suite (`npm test` & `npm run test:coverage`) covering winter inversion physics, dual-scale (`uaqi` & `us_epa`) forecast windows, emission/CADR impact math, URL sanitization, malformed-timestamp resilience, Maps attribution/fallback/quota behavior, live HTTP route integration tests (`/api/health`, security headers, 400 validation, malformed JSON, 404, 429 rate limiting), and React Testing Library (`jsdom`) UI component tests.
- **Accessibility:** Semantic landmarks, skip-to-main-content link, `aria-live` polite announcements, `aria-busy` loading states, WAI-ARIA `tablist`/`tab`/`tabpanel` with arrow-key navigation, WAI-ARIA `combobox` autocomplete with `aria-invalid`/`aria-describedby`, modal keyboard focus trap with scroll lock & focus restoration, visible SVG keyboard focus halos & `<title>`/`<desc>` semantics, WCAG AA contrast with text+icon labels, and captioned Gemini TTS / Web Speech audio briefings.

---

## 7. Local Setup & Verification

```bash
npm install
cp .env.example .env      # Add GEMINI_API_KEY and VITE_GOOGLE_MAPS_API_KEY / GOOGLE_MAPS_API_KEY
npm run lint              # ESLint (TS, React Hooks, jsx-a11y) + strict tsc --noEmit
npm test                  # Run Vitest unit, API integration, and React component tests
npm run test:coverage     # Generate v8 code coverage report
npm run build             # Build production client bundle
npm run dev               # Start Express + Vite dev server on port 3000
```
