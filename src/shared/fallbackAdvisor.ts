import {
  calculateChoiceImpact,
  WHO_24H_PM25_LIMIT,
  type ActionPlanInput,
  type AdvisorAnswer,
  type AdvisorPlan,
  type AdvisorQuestionInput,
  type ImpactMetrics,
  type IndoorHack,
  type RoutineRecommendation,
  type SustainableSwap,
} from './airQualityModel.ts';

function selectVariant<T>(items: ReadonlyArray<T>, variantIndex: number): T {
  return items[Math.abs(variantIndex) % items.length];
}

function buildFallbackRoutines(
  input: ActionPlanInput,
  impact: ImpactMetrics,
  cleanWin: string,
  peakWin: string,
  sensitiveLabel: string
): RoutineRecommendation[] {
  const { householdProfile: prof } = input;
  return [
    {
      timeWindow: 'Morning Rush (7:00 AM – 9:30 AM)',
      title: 'Low-Exposure School & Commute Dispatch',
      guidance:
        prof.commuteMode === 'gas_car'
          ? `Combine errands or take metro/bus instead of cold-starting your car for today's ${prof.dailyCommuteKm} km trip; equip ${sensitiveLabel} with fitted KN95/N95 masks.`
          : 'Stick to quieter residential side streets away from arterial traffic and wear a snug KN95/N95 respirator if haze lingers.',
      emissionImpact: `Avoids ~${impact.dailyCo2SavedGrams.toLocaleString()} g CO2e and ${impact.dailyNoxSavedGrams} g NOx`,
      exposureImpact: `Cuts peak roadside PM2.5 inhalation by ~${impact.pm25InhalationReductionPct}%`,
      priority: 'critical',
    },
    {
      timeWindow: `Cleanest Window (${cleanWin})`,
      title: '15-Minute Cross-Ventilation & Fresh Errands',
      guidance:
        'Open opposite windows briefly to flush indoor CO2 and cooking VOCs when outdoor dispersion peaks, then latch windows before afternoon cooling.',
      emissionImpact: 'Zero energy penalty compared to mechanical ventilation',
      exposureImpact: 'Refreshes indoor oxygen while keeping PM2.5 buildup minimal',
      priority: 'recommended',
    },
    {
      timeWindow: 'Cooking & Evening Prep (5:30 PM – 7:30 PM)',
      title: 'Clean-Kitchen Exhaust & Particle Capture',
      guidance:
        prof.heatingSource === 'electric_heat_pump'
          ? 'Run your range hood on medium-high and keep a portable HEPA unit in the adjacent living area while simmering or frying.'
          : 'Favor electric kettle, induction burner, or pressure cooker over open flames to avoid indoor NO2 and ultrafine spikes.',
      emissionImpact:
        'Eliminates indoor combustion NO2 spikes (~18% lower indoor particulate load)',
      exposureImpact: `Protects indoor baseline near ${impact.estimatedIndoorPm25UgM3} µg/m³`,
      priority: 'recommended',
    },
    {
      timeWindow: `Peak Smog Trap (${peakWin})`,
      title: 'Clean-Room Lockdown & Nighttime Filtration',
      guidance: `Keep ${prof.householdSize} family members indoors in your main sleeping zone (${Math.round(prof.homeSizeSqM * 0.35)} m² clean room), seal drafty door sweeps, and run filtration continuously.`,
      emissionImpact: 'Reduces HVAC thermal loss via draft sealing',
      exposureImpact: `Lowers overnight indoor PM2.5 by ${impact.estimatedIndoorPm25DropPct}%`,
      priority: 'critical',
    },
  ];
}

function buildFallbackIndoorHacks(input: ActionPlanInput, impact: ImpactMetrics): IndoorHack[] {
  const { householdProfile: prof } = input;
  const purifierCadr = Math.round(prof.homeSizeSqM * 4.5);

  return [
    {
      title:
        prof.filtrationLevel === 'diy_merv13'
          ? 'Optimize Your DIY MERV-13 Box-Fan Cube'
          : prof.filtrationLevel === 'hepa_purifier'
            ? `Position HEPA Unit for ${purifierCadr} m³/h Clean Air Delivery`
            : 'Build a 4-Filter Corsi-Rosenthal MERV-13 Cube',
      mechanism:
        'High-surface-area MERV-13 / H13 pleated media captures 85–99% of PM2.5 combustion aerosols on every pass without generating ozone.',
      actionSteps: [
        `Target ${purifierCadr} m³/h total airflow (~4.5 air changes/hour) across your ${prof.homeSizeSqM} m² home.`,
        'Place the unit 60 cm away from walls in the room where sensitive members spend the most hours.',
        'Run continuously on medium speed overnight.',
      ],
      directImpact: `Lowers indoor PM2.5 by ${impact.estimatedIndoorPm25DropPct}% (to ~${impact.estimatedIndoorPm25UgM3} µg/m³)`,
      estimatedCostTier: prof.filtrationLevel === 'none' ? 'Low-Cost' : 'Free',
    },
    {
      title: 'Door-Sweep & Window-Sash Draft Sealing',
      mechanism:
        'Pressure differentials pull cold polluted street air through 2–4 mm perimeter gaps during inversions.',
      actionSteps: [
        'Test exterior doors and sliding window tracks for drafts.',
        'Apply peel-and-stick foam tape or door stoppers before evening cooling.',
      ],
      directImpact: 'Cuts outdoor smog infiltration rate by 25–35% overnight',
      estimatedCostTier: 'Free',
    },
    {
      title: 'Wet-Dusting & Zero-Smoke Surface Care',
      mechanism: 'Dry sweeping resuspends settled PM2.5 back into children’s breathing height.',
      actionSteps: [
        'Wipe window sills and floors with damp microfiber cloths every 2–3 days.',
        'Skip incense, candles, and aerosol sprays during smog episodes.',
        'Leave outdoor shoes at the entry mat.',
      ],
      directImpact: 'Prevents indoor resuspended particle spikes of 20–40 µg/m³',
      estimatedCostTier: 'Free',
    },
  ];
}

function buildFallbackSwaps(
  input: ActionPlanInput,
  impact: ImpactMetrics,
  cleanWin: string
): SustainableSwap[] {
  const { householdProfile: prof } = input;
  return [
    {
      currentHabit: `${prof.dailyCommuteKm} km/day by ${prof.commuteMode.replace('_', ' ')}`,
      sustainableAlternative:
        prof.commuteMode === 'walk_bike' || prof.commuteMode === 'public_transit'
          ? 'Keep transit/walking habit and shift timing to cleanest midday corridor'
          : 'Shift 3+ weekly trips to Metro/bus, e-bike, or carpool',
      directHealthBenefit: 'Avoids concentrated cabin exhaust from stop-and-go winter idling.',
      emissionReduction: `Saves ~${impact.dailyCo2SavedGrams.toLocaleString()} g CO2e & ${impact.dailyNoxSavedGrams} g NOx daily`,
      feasibilityNote: 'Trip-chaining errands cuts cold-start tailpipe emissions.',
    },
    {
      currentHabit: `Primary heating/cooking via ${prof.heatingSource.replace('_', ' ')}`,
      sustainableAlternative:
        prof.heatingSource === 'electric_heat_pump'
          ? 'Pair heat pump with smart setback & induction simmering'
          : 'Use induction/electric kettle & pressure cooker for high-heat meals',
      directHealthBenefit: 'Eliminates indoor NO2, CO, and ultrafine combustion aerosols.',
      emissionReduction: 'Cuts household winter combustion PM2.5 & NO2 by 40–70%',
      feasibilityNote:
        'A portable induction burner handles boiling and stir-frying on a standard outlet.',
    },
    {
      currentHabit: 'All-day window cracking or unsealed commutes',
      sustainableAlternative: `Timed 15-min purge during ${cleanWin} + fitted KN95/N95 masks`,
      directHealthBenefit: 'Blocks >=95% of 0.3–2.5 µm smog particles while refreshing indoor air.',
      emissionReduction: 'Lowers winter space-heating demand by 8–12%',
      feasibilityNote: 'Rotate 4 N95 masks in paper bags to reduce disposable waste by 75%.',
    },
  ];
}

/** Synthesizes a deterministic, telemetry-grounded household plan when GenAI quotas are unavailable. */
export function buildAdaptiveActionPlan(input: ActionPlanInput, variantIndex = 0): AdvisorPlan {
  const { householdProfile: prof } = input;
  const cleanWin = input.cleanestWindowLabel ?? '1:00 PM – 3:00 PM';
  const peakWin = input.peakSmogWindowLabel ?? '7:00 PM – 10:00 PM';
  const impact = calculateChoiceImpact(prof, input.pm25UgM3, {
    adoptTransitOrWalk: true,
    adoptTimedVentilationAndFiltration: true,
    adoptElectricCookingOrHeating: true,
    wearN95DuringPeak: true,
  });

  const sensitiveLabel =
    prof.sensitiveGroups.length > 0 ? prof.sensitiveGroups.join(' & ') : 'all household members';
  const scaleLabel = input.aqiScale === 'us_epa' ? 'US EPA AQI' : 'Universal AQI';
  const whoRatio = Math.max(0.2, input.pm25UgM3 / WHO_24H_PM25_LIMIT).toFixed(1);

  const headlines = [
    `Protect ${prof.householdName} in ${input.locationName} by scheduling outdoor errands during ${cleanWin} and filtering indoor air through ${peakWin}.`,
    `With PM2.5 at ${input.pm25UgM3.toFixed(1)} µg/m³ in ${input.locationName}, shift trips to ${cleanWin} and cut indoor particulates by up to ${impact.estimatedIndoorPm25DropPct}%.`,
    `Keep ${sensitiveLabel} safe in ${input.locationName} today: seal drafts before ${peakWin} and use zero-tailpipe travel for your ${prof.dailyCommuteKm} km routine.`,
  ];

  const summaries = [
    `${input.locationName} currently reads ${scaleLabel} ${Math.round(input.currentAqi)} (${input.currentCategory}) with PM2.5 at ${input.pm25UgM3.toFixed(1)} µg/m³ (${whoRatio}× the WHO 24-hour guideline). ${input.inversionSummary} Special care is advised for ${sensitiveLabel}.`,
    `At ${input.temperatureC.toFixed(1)}°C and ${input.windSpeedKmh.toFixed(0)} km/h wind, ${input.inversionSeverity.toLowerCase()} inversion trapping is concentrating ${input.dominantPollutant.toUpperCase()} near street level in ${input.locationName}. Timing ventilation to ${cleanWin} keeps indoor exposure near ${impact.estimatedIndoorPm25UgM3} µg/m³.`,
  ];

  const communityActions = [
    `Coordinate a "No-Idling School Drop-Off" pledge with neighboring families in ${input.locationName}.`,
    `Share daily clean-air window alerts (${cleanWin}) in your parent group so outdoor sports avoid peak ${peakWin} smog.`,
    `Organize a neighborhood bulk buy for MERV-13 filters and box fans to equip elderly residents and local classrooms in ${input.locationName}.`,
  ];

  return {
    headline: selectVariant(headlines, variantIndex),
    winterSmogSummary: selectVariant(summaries, variantIndex),
    dailyRoutines: buildFallbackRoutines(input, impact, cleanWin, peakWin, sensitiveLabel),
    indoorHacks: buildFallbackIndoorHacks(input, impact),
    sustainableSwaps: buildFallbackSwaps(input, impact, cleanWin),
    communityAction: selectVariant(communityActions, variantIndex),
    generatedAt: new Date().toISOString(),
  };
}

/** Synthesizes a deterministic, source-backed answer when GenAI grounding quotas are unavailable. */
export function buildAdaptiveAdvisorAnswer(params: AdvisorQuestionInput): AdvisorAnswer {
  const q = params.question.toLowerCase();
  const aqiLabel = params.aqiScale === 'us_epa' ? 'US EPA AQI' : 'UAQI';
  const whoMult = Math.max(0.2, params.pm25UgM3 / WHO_24H_PM25_LIMIT).toFixed(1);

  if (
    params.mode === 'maps_sanctuaries' ||
    q.includes('librar') ||
    q.includes('sanctuar') ||
    q.includes('transit')
  ) {
    return {
      markdown: [
        `For **${params.locationName}** (**${aqiLabel} ${Math.round(params.currentAqi)}**, PM2.5 **${params.pm25UgM3.toFixed(1)} µg/m³**, ${whoMult}× WHO limit) and your household (${params.householdSummary}):`,
        '',
        `• **Public Libraries & Civic Centers:** Positive HVAC pressure with MERV-11 to MERV-13 filtration makes these ideal indoor shelters during peak haze in ${params.locationName}.`,
        '• **Electric Metro / Rail Stations:** Choosing metro or bus transit shields children from roadside exhaust plumes while cutting cold-start NOx.',
        `• **Nearby Options:** Check the Clean-Air Sanctuaries panel above for real-time walking distances near ${params.coordinates.lat.toFixed(3)}, ${params.coordinates.lng.toFixed(3)}.`,
      ].join('\n'),
      sources: [
        {
          title: `Explore Clean-Air Spaces near ${params.locationName} (OpenStreetMap)`,
          uri: `https://www.openstreetmap.org/?mlat=${params.coordinates.lat}&mlon=${params.coordinates.lng}#map=14/${params.coordinates.lat}/${params.coordinates.lng}`,
          kind: 'maps',
        },
        {
          title: `View ${params.locationName} on Google Maps`,
          uri: `https://www.google.com/maps/search/public+library+transit/@${params.coordinates.lat},${params.coordinates.lng},14z`,
          kind: 'maps',
        },
      ],
    };
  }

  if (q.includes('box') || q.includes('merv') || q.includes('diy') || q.includes('filter')) {
    const steps = [
      'Tape **four 20×20×1" MERV-13 pleated filters** into a cube with a 20-inch UL-listed box fan on top blowing **upward**.',
      'Seal every cardboard corner seam tightly so air passes strictly through the MERV-13 media.',
      'Add a cardboard shroud over the fan corners to boost Clean Air Delivery Rate (CADR) to **450–650 CFM**.',
      'Run continuously on Low or Medium speed at least 50 cm from walls to cut bedroom PM2.5 by ~50–65%.',
    ];
    return {
      markdown: [
        `For your home in **${params.locationName}** (PM2.5 **${params.pm25UgM3.toFixed(1)} µg/m³**), a DIY Corsi-Rosenthal MERV-13 cube is an effective, zero-ozone safeguard:`,
        '',
        ...steps.map((s, idx) => `${idx + 1}. ${s}`),
      ].join('\n'),
      sources: [
        {
          title: 'US EPA Guide to Air Cleaners in the Home',
          uri: 'https://www.epa.gov/indoor-air-quality-iaq/air-cleaners-and-air-filters-home',
          kind: 'web',
        },
      ],
    };
  }

  return {
    markdown: [
      `Live local context for **${params.locationName}** (${aqiLabel} **${Math.round(params.currentAqi)}**, PM2.5 **${params.pm25UgM3.toFixed(1)} µg/m³**):`,
      '',
      `• **Respiratory Protection:** With PM2.5 at **${params.pm25UgM3.toFixed(1)} µg/m³** (${whoMult}× WHO 24-hour guideline), wear fitted **KN95 / N95 / FFP2** masks outdoors for sensitive groups (${params.householdSummary}).`,
      `• **School & Outdoor Recess:** When ${aqiLabel} enters Sensitive Risk or Unhealthy ranges, move vigorous outdoor sports indoors and restrict walks to the cleanest midday window.`,
      '• **Zero-Emission Routine Shifts:** Avoid outdoor burning, reduce car idling near schools, and use electric/induction cooking with exhaust ventilation.',
    ].join('\n'),
    sources: [
      {
        title: 'WHO Global Air Quality Guidelines',
        uri: 'https://www.who.int/news-room/feature-stories/detail/what-are-the-who-air-quality-guidelines',
        kind: 'web',
      },
      {
        title: 'AirNow AQI & School Flag Guidance',
        uri: 'https://www.airnow.gov/aqi/aqi-basics/',
        kind: 'web',
      },
    ],
  };
}
