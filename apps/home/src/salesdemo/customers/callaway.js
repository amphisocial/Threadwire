/* =========================================================================
   Callaway Cars: sales demo configuration.

   Everything Callaway-specific lives here; the layout in SalesDemo.jsx and
   the search in engine.js are shared by every customer demo under
   /salesdemo/. Part names, part numbers, install sheets and services come
   from Callaway's public pages (callawaycars.com, read December 2026).
   A part number, price or stock level is shown only where Callaway's own
   pages showed one; nothing is invented.

   Fitment: each part lists the vehicles it fits as
     { v: vehicle key, y: [first year, last year], only: [trims], not: [trims] }
   `only` means the part needs one of those trims or options, `not` means it
   doesn't fit any of them. A vehicle with a `parent` (the Twin Turbo C4) is a
   special version of that car: its parts show as "check" for the plain car.
   ========================================================================= */

export const vehicles = [
  { key: "c8", label: "Corvette C8", years: [2020, 2026], words: ["c8", "mid engine", "mid-engine"] },
  { key: "c7", label: "Corvette C7", years: [2014, 2019], words: ["c7"] },
  { key: "c6", label: "Corvette C6", years: [2005, 2013], words: ["c6"] },
  { key: "c5", label: "Corvette C5", years: [1997, 2004], words: ["c5"] },
  { key: "c4tt", label: "Callaway Twin Turbo Corvette (C4)", years: [1987, 1991], parent: "c4", words: ["twin turbo", "cttc", "b2k", "c4 twin turbo", "c4tt"] },
  { key: "c4", label: "Corvette C4", years: [1984, 1996], words: ["c4"] },
  { key: "camaro", label: "Camaro", years: [1993, 2015], words: ["camaro"] },
  { key: "sporttruck", label: "Callaway SportTruck", years: [2010, 2013], words: ["sporttruck", "sport truck", "silverado", "truck"] },
  { key: "mp", label: "Callaway MP-Series supercharged car", years: [1997, 2011], words: ["mp-series", "mp series", "mp112", "mp122"] },
  { key: "mazda", label: "MAZDASPEED Protegé", years: [2003, 2003], words: ["mazda", "mazdaspeed", "protege", "protegé"] },
];

// Trims and options that change what fits. `words` are how people type them.
export const trims = [
  { key: "z06", label: "Z06", words: ["z06", "zo6"] },
  { key: "gs", label: "Grand Sport", words: ["grand sport", "gs"] },
  { key: "stingray", label: "Stingray", words: ["stingray"] },
  { key: "eray", label: "E-Ray", words: ["e-ray", "eray", "e ray"] },
  { key: "npp", label: "NPP dual-mode exhaust", words: ["npp", "dual mode", "dual-mode"] },
  { key: "ls3", label: "LS3 engine", words: ["ls3"] },
  { key: "widebody", label: "Wide body", words: ["wide body", "widebody"] },
  { key: "auto", label: "Automatic", words: ["automatic", "auto trans", "auto"] },
];

export const categories = [
  { key: "turbo", label: "Turbo and intake" },
  { key: "intake", label: "Air intake" },
  { key: "supercharging", label: "Supercharging" },
  { key: "cooling", label: "Cooling and heat shields" },
  { key: "exhaust", label: "Exhaust" },
  { key: "shifter", label: "Shifters" },
  { key: "suspension", label: "Suspension" },
  { key: "body", label: "Body and aero" },
  { key: "wheels", label: "Wheels and lug nuts" },
  { key: "covers", label: "Car covers" },
  { key: "vehicle", label: "Callaway vehicles" },
];

// How customers describe things, mapped to words the catalogue uses.
export const synonyms = {
  belt: ["serpentine", "drive belt", "accessory drive"],
  serpentine: ["belt"],
  muffler: ["exhaust"],
  exhaust: ["double-d", "muffler", "tip"],
  intake: ["honker", "air box", "inlet", "air filter"],
  "cold air": ["honker", "intake"],
  filter: ["air filter element"],
  shifter: ["s4", "short throw", "shift"],
  "short throw": ["s4", "shifter"],
  wheel: ["wheels", "rim", "forged"],
  rims: ["wheel"],
  rim: ["wheel"],
  wing: ["spoiler", "aerospoiler"],
  spoiler: ["aerospoiler", "wing"],
  coilover: ["coil-over"],
  "coil over": ["coil-over"],
  suspension: ["coil-over", "shocks"],
  shocks: ["coil-over"],
  wastegate: ["waste gate"],
  boost: ["wastegate", "diaphragm", "turbo", "supercharger"],
  overheating: ["cooling", "water pump", "coolant", "heatshield", "heat shield"],
  coolant: ["cooling", "water pump", "coolant temp"],
  "heat shield": ["heatshield"],
  heatshield: ["heat shield"],
  gasket: ["gasket", "seal"],
  seal: ["gasket"],
  blower: ["supercharger"],
  supercharger: ["blower", "supercharging"],
  turbo: ["turbocharging", "twin turbo", "wastegate", "intercooler"],
  hose: ["hose connector", "coupler"],
  coupler: ["hose connector"],
  cover: ["car cover"],
  lug: ["lug nut", "locking"],
  install: ["instructions", "installation"],
  instructions: ["install", "sheet"],
};

const C4TT = [{ v: "c4tt", y: [1988, 1991] }];

export const catalogue = [
  // ---------------------------------------------------------- C4 Twin Turbo: turbo and intake
  { id: "c4-ramshorn-thin-2316", name: "Hose Connector, Ram's Horn, 2\" x 2 3/16\", Thin", cat: "turbo", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["hose", "coupler", "ram's horn", "turbo"], schematic: 3 },
  { id: "c4-ramshorn-thin-22", name: "Hose Connector, Ram's Horn, 2\" x 2\", Thin", cat: "turbo", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["hose", "coupler", "ram's horn"], schematic: 3 },
  { id: "c4-intercooler-hose", name: "Hose Connector, Intercooler, 2\" x 2\", Thick", cat: "turbo", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["hose", "intercooler", "coupler"], schematic: 2 },
  { id: "c4-airbox-tube-1990", name: "Air Box Tube, 1990 Callaway Twin Turbo", cat: "turbo", fits: [{ v: "c4tt", y: [1990, 1990] }], ownership: true, tags: ["air box", "intake", "tube"], schematic: 1 },
  { id: "c4-air-filter", name: "Air Filter Element, 1988-91 Callaway Twin Turbo, Paper", cat: "turbo", fits: C4TT, ownership: true, tags: ["air filter", "filter", "intake", "service item"], schematic: 1 },
  { id: "c4-boost-retard", name: "Diaphragm, Boost Retard, Callaway Twin Turbo", cat: "turbo", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["diaphragm", "boost", "timing"], schematic: 4 },
  { id: "c4-wastegate-diaphragm", name: "Diaphragm, Wastegate, 1988-91 Callaway Twin Turbo", pn: "209.42.2659", cat: "turbo", fits: C4TT, ownership: true, price: 134.05, stock: "out", tags: ["wastegate", "diaphragm", "boost"], schematic: 4 },
  { id: "c4-exh-manifold-gaskets", name: "Gasket Set, Exhaust Manifold, 1987 Callaway Twin Turbo", cat: "turbo", fits: [{ v: "c4tt", y: [1987, 1987] }], ownership: true, tags: ["gasket", "exhaust manifold", "leak"], schematic: 5 },
  { id: "c4-egr-gasket", name: "Gasket, EGR Valve, 1988-91 Callaway Twin Turbo", cat: "turbo", fits: C4TT, ownership: true, tags: ["gasket", "egr"], schematic: 5 },
  { id: "c4-wg-cover-gasket", name: "Gasket, Wastegate Cover, Rotomaster", cat: "turbo", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["gasket", "wastegate", "rotomaster"], schematic: 4 },
  { id: "c4-wg-gasket", name: "Gasket, Wastegate, Rotomaster", cat: "turbo", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["gasket", "wastegate", "rotomaster"], schematic: 4 },
  { id: "c4-oil-drain-gasket", name: "Gasket, Oil Drain, IHI Turbo", cat: "turbo", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["gasket", "oil drain", "ihi", "turbo", "oil leak"], schematic: 5 },

  // ---------------------------------------------------------- C4 Twin Turbo: cooling and heat shields
  { id: "c4-water-pump-pulley", name: "Pulley, Water Pump, 1988-91 Callaway Twin Turbo", cat: "cooling", fits: C4TT, ownership: true, tags: ["pulley", "water pump", "cooling"], schematic: 6 },
  { id: "c4-belt-1987", name: "Serpentine Belt, Accessory Drive, 1987 Callaway Twin Turbo", cat: "cooling", fits: [{ v: "c4tt", y: [1987, 1987] }], ownership: true, tags: ["belt", "serpentine", "accessory drive", "service item"], schematic: 6 },
  { id: "c4-belt-8891", name: "Serpentine Belt, Accessory Drive, 1988-91 Callaway Twin Turbo", cat: "cooling", fits: C4TT, ownership: true, tags: ["belt", "serpentine", "accessory drive", "service item"], schematic: 6 },
  { id: "c4-coolant-sender", name: "Coolant Temp Sending Unit, 1987-89 Callaway Twin Turbo", cat: "cooling", fits: [{ v: "c4tt", y: [1987, 1989] }], ownership: true, tags: ["coolant", "temperature", "sensor", "gauge"], schematic: 6 },
  { id: "c4-hs-auto-lh-a", name: "Heatshield, Auto Trans, LH (A)", cat: "cooling", fits: [{ v: "c4tt", y: [1987, 1991], only: ["auto"] }], ownership: true, tags: ["heatshield", "heat shield", "transmission"] },
  { id: "c4-hs-auto-lh-b", name: "Heatshield, Auto Trans, LH (B)", cat: "cooling", fits: [{ v: "c4tt", y: [1987, 1991], only: ["auto"] }], ownership: true, tags: ["heatshield", "heat shield", "transmission"] },
  { id: "c4-hs-booster-87", name: "Heatshield, Brake Booster, 1987 Callaway Twin Turbo", cat: "cooling", fits: [{ v: "c4tt", y: [1987, 1987] }], ownership: true, tags: ["heatshield", "heat shield", "brake booster"] },
  { id: "c4-hs-booster-8891", name: "Heatshield, Brake Booster, 1988-91 Callaway Twin Turbo", cat: "cooling", fits: C4TT, ownership: true, tags: ["heatshield", "heat shield", "brake booster"] },
  { id: "c4-hs-dne-wiring", name: "Heatshield, DNE Trans Wiring, Callaway Twin Turbo", cat: "cooling", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["heatshield", "heat shield", "wiring", "transmission"] },
  { id: "c4-hs-exh-dip", name: "Heatshield, Exhaust, Callaway Twin Turbo, with dipstick cutout", cat: "cooling", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["heatshield", "heat shield", "exhaust", "dipstick"] },
  { id: "c4-hs-exh-nodip", name: "Heatshield, Exhaust, Callaway Twin Turbo, without dipstick cutout", cat: "cooling", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["heatshield", "heat shield", "exhaust"] },
  { id: "c4-hs-exh-rear", name: "Heatshield, Exhaust, Rear, Callaway Twin Turbo", cat: "cooling", fits: [{ v: "c4tt", y: [1987, 1991] }], ownership: true, tags: ["heatshield", "heat shield", "exhaust", "rear"] },

  // ---------------------------------------------------------- C4 body
  { id: "c4-aeromask", name: "Aeromask Front Fascia Cover, 1987-91 Twin Turbo Corvette", pn: "200.42.8000", sheet: "903.42.9851A", cat: "body", fits: [{ v: "c4tt", y: [1987, 1991] }], tags: ["fascia", "nose", "front", "bra", "cover"] },

  // ---------------------------------------------------------- C5
  { id: "c5-honker-0104", name: "Honker Air Intake, 2001-04 Corvette", pn: "203.50.2502", sheet: "903.50.9850M", cat: "intake", fits: [{ v: "c5", y: [2001, 2004] }], tags: ["intake", "cold air", "honker"] },
  { id: "c5-honker-9700", name: "Honker Air Intake, 1997-2000 Corvette", pn: "203.51.2502", sheet: "903.51.9850L", cat: "intake", fits: [{ v: "c5", y: [1997, 2000] }], tags: ["intake", "cold air", "honker"] },
  { id: "c5-doubled", name: "Double-D Exhaust System, 1997-2004 Corvette", pn: "208.50.4800", sheet: "908.50.9900A", cat: "exhaust", fits: [{ v: "c5", y: [1997, 2004] }], tags: ["exhaust", "double-d", "muffler", "sound"] },
  { id: "c5-tip-panel", name: "Double-D Exhaust Tip Surround Panel, 1997-2004 Corvette", pn: "250.50.4800", sheet: "950.50.9900A", cat: "exhaust", fits: [{ v: "c5", y: [1997, 2004] }], tags: ["exhaust", "tip", "panel", "rear"] },
  { id: "c5-s4-oem", name: "S4 Shifter, 1997-2004 Corvette, for OEM knob", pn: "212.50.6001", sheet: "912.50.9901", cat: "shifter", fits: [{ v: "c5", y: [1997, 2004] }], tags: ["shifter", "s4", "short throw", "manual"], note: "Uses your OEM shift knob." },
  { id: "c5-s4-spherical", name: "S4 Shifter, 1997-2004 Corvette, with screw-on spherical Callaway knob", pn: "212.60.6000", sheet: "912.60.9900A", cat: "shifter", fits: [{ v: "c5", y: [1997, 2004] }], tags: ["shifter", "s4", "short throw", "manual", "knob"], note: "Comes with a screw-on spherical Callaway knob." },
  { id: "c5-coilover", name: "Coil-Over Suspension, 1997-2004 Corvette", pn: "220.50.6310–6314", sheet: "920.65.9800A", cat: "suspension", fits: [{ v: "c5", y: [1997, 2004] }], tags: ["suspension", "coil-over", "lowering", "handling", "track"] },

  // ---------------------------------------------------------- C6
  { id: "c6-honker-0507", name: "Honker Air Intake, 2005-07 Corvette (not Z06), without supercharger", pn: "203.60.2500", sheet: "903.60.9850H", cat: "intake", fits: [{ v: "c6", y: [2005, 2007], not: ["z06"] }], tags: ["intake", "cold air", "honker"], note: "For cars without a supercharger." },
  { id: "c6-honker-z06-nodiff", name: "Honker Air Intake, 2006-13 Z06 and 2008-13 LS3, without diffuser panel", pn: "203.67.2500", sheet: "903.67.9850B", cat: "intake", fits: [{ v: "c6", y: [2006, 2013], only: ["z06"] }, { v: "c6", y: [2008, 2013], only: ["ls3"] }], tags: ["intake", "cold air", "honker"], note: "For a modified engine calibration. Without supercharger." },
  { id: "c6-honker-z06-diff", name: "Honker Air Intake, 2006-13 Z06 and 2008-13 LS3, with diffuser panel", pn: "203.67.2501", sheet: "903.67.9852B", cat: "intake", fits: [{ v: "c6", y: [2006, 2013], only: ["z06"] }, { v: "c6", y: [2008, 2013], only: ["ls3"] }], tags: ["intake", "cold air", "honker", "diffuser"], note: "Works with the OEM engine calibration. Without supercharger." },
  { id: "c6-doubled-0508", name: "Double-D Exhaust System, 2005-08 Corvette (not Z06 or NPP)", pn: "208.60.4800", sheet: "908.60.9900A", cat: "exhaust", fits: [{ v: "c6", y: [2005, 2008], not: ["z06", "npp"] }], tags: ["exhaust", "double-d", "muffler", "sound"] },
  { id: "c6-doubled-0913", name: "Double-D Exhaust System, 2009-13 Corvette (not Z06 or NPP)", pn: "208.69.4800", sheet: "908.60.9900A", cat: "exhaust", fits: [{ v: "c6", y: [2009, 2013], not: ["z06", "npp"] }], tags: ["exhaust", "double-d", "muffler", "sound"] },
  { id: "c6-s4-spherical", name: "S4 Shifter, 2005-13 Corvette, with threaded spherical Callaway knob", pn: "212.60.6000", sheet: "912.60.9900", cat: "shifter", fits: [{ v: "c6", y: [2005, 2013] }], tags: ["shifter", "s4", "short throw", "manual", "knob"], note: "Comes with a threaded spherical Callaway knob." },
  { id: "c6-s4-oem-0507", name: "S4 Shifter, 2005-07 Corvette, for OEM or aftermarket knob", pn: "212.60.6001", sheet: "912.60.9901", cat: "shifter", fits: [{ v: "c6", y: [2005, 2007] }], tags: ["shifter", "s4", "short throw", "manual"] },
  { id: "c6-s4-oem-0813", name: "S4 Shifter, 2008-13 Corvette, for OEM or aftermarket knob", pn: "212.68.6001", sheet: "912.60.9902", cat: "shifter", fits: [{ v: "c6", y: [2008, 2013] }], tags: ["shifter", "s4", "short throw", "manual"] },
  { id: "c6-coilover", name: "Coil-Over Suspension, 2005-13 Corvette", pn: "220.60.6310–6313", sheet: "920.65.9800A", cat: "suspension", fits: [{ v: "c6", y: [2005, 2013] }], tags: ["suspension", "coil-over", "lowering", "handling", "track"] },
  { id: "c6-sc-belt-front", name: "Supercharger Drive Belt, Front, 2005-13 Corvette", cat: "supercharging", fits: [{ v: "c6", y: [2005, 2013] }], tags: ["belt", "supercharger", "drive belt", "service item"], note: "For Callaway supercharged cars." },
  { id: "c6-sc-belt-rear-tvs", name: "Supercharger Drive Belt, Rear, 2008-13 Corvette TVS-Series", cat: "supercharging", fits: [{ v: "c6", y: [2008, 2013] }], tags: ["belt", "supercharger", "tvs", "drive belt", "service item"], note: "For Callaway TVS-Series supercharged cars." },
  { id: "c6-sc-inlet", name: "Supercharger Inlet Housing, 2005-13 Corvette MP112-122, Polished", cat: "supercharging", fits: [{ v: "c6", y: [2005, 2013] }], tags: ["supercharger", "inlet", "housing", "mp112", "mp122", "polished"] },
  { id: "mp-sc-belt-rear", name: "Supercharger Drive Belt, Rear, 1997-11 Callaway MP-Series", cat: "supercharging", fits: [{ v: "mp", y: [1997, 2011] }, { v: "c6", y: [2005, 2011] }, { v: "sporttruck", y: [2010, 2011] }], tags: ["belt", "supercharger", "mp-series", "drive belt", "service item"], note: "Listed on both the C6 and SUV/Truck pages: one part, several cars." },

  // ---------------------------------------------------------- C7
  { id: "c7-hd-cooling", name: "HD Cooling System, 2015-19 Corvette Z06", cat: "cooling", fits: [{ v: "c7", y: [2015, 2019], only: ["z06"] }], tags: ["cooling", "heat exchanger", "track", "overheating", "intercooler"] },
  { id: "c7-s4", name: "S4 Shifter, 2014-19 Corvette, for OEM or aftermarket C7 knob", pn: "212.72.6001", sheet: "912.71.9900", cat: "shifter", fits: [{ v: "c7", y: [2014, 2019] }], tags: ["shifter", "s4", "short throw", "manual"], note: "Knob not included." },
  { id: "c7-doubled", name: "Double-D Exhaust System, 2014-19 Corvette", cat: "exhaust", fits: [{ v: "c7", y: [2014, 2019], not: ["z06"] }], tags: ["exhaust", "double-d", "muffler", "sound"] },
  { id: "c7-doubled-z06", name: "Double-D Exhaust System, 2015-19 Corvette Z06", cat: "exhaust", fits: [{ v: "c7", y: [2015, 2019], only: ["z06"] }], tags: ["exhaust", "double-d", "muffler", "sound"] },
  { id: "c7-aerospoiler-stingray", name: "AeroSpoiler, Callaway Carbon, C7 Corvette Stingray", cat: "body", fits: [{ v: "c7", y: [2014, 2019], not: ["z06", "gs"] }], tags: ["spoiler", "wing", "carbon fiber", "aero", "rear"] },
  { id: "c7-aerospoiler-z06", name: "AeroSpoiler, Callaway Carbon, C7 Corvette Z06 and Grand Sport", cat: "body", fits: [{ v: "c7", y: [2015, 2019], only: ["z06"] }, { v: "c7", y: [2017, 2019], only: ["gs"] }], tags: ["spoiler", "wing", "carbon fiber", "aero", "rear"] },
  { id: "c7-aerosurround", name: "AeroSurround Hood Trim Ring, C7 Corvette", cat: "body", fits: [{ v: "c7", y: [2014, 2019] }], video: true, tags: ["hood", "trim", "carbon fiber", "aero"], note: "Callaway has an install video for this one." },

  // ---------------------------------------------------------- C8
  { id: "c8-wheels-std", name: "Callaway Forged C8 Corvette Wheel Set, Standard Body", cat: "wheels", fits: [{ v: "c8", y: [2020, 2026], not: ["widebody", "z06", "eray"] }], tags: ["wheels", "forged", "rims", "set"], note: "Wide-body C8s (Z06, E-Ray) take the Wide Body set." },
  { id: "c8-wheels-wide", name: "Callaway Forged C8 Corvette Wheel Set, Wide Body", cat: "wheels", fits: [{ v: "c8", y: [2020, 2026], only: ["widebody", "z06", "eray"] }], tags: ["wheels", "forged", "rims", "set", "wide body"] },
  { id: "c8-lugs", name: "Locking Lug Nut Set, C8 Corvette", cat: "wheels", fits: [{ v: "c8", y: [2020, 2026] }], tags: ["lug nut", "locking", "wheel lock", "security"] },
  { id: "c8-cover", name: "Car Cover, 2020-2026 Corvette", cat: "covers", fits: [{ v: "c8", y: [2020, 2026] }], tags: ["car cover", "cover", "storage", "indoor"] },
  { id: "c8-supercharged", name: "Callaway Supercharged Corvette C8, Stingray or E-Ray (reservation)", cat: "vehicle", fits: [{ v: "c8", y: [2020, 2026], only: ["stingray", "eray"] }], tags: ["supercharged", "supercharger", "package", "reserve", "upgrade", "horsepower", "power"], note: "A reservation for the Callaway package, not a bolt-on part." },
  { id: "c8-35th", name: "Upgrade, 35th Anniversary Edition Callaway Corvette C8", cat: "vehicle", fits: [{ v: "c8", y: [2020, 2026] }], tags: ["35th anniversary", "upgrade", "edition", "package"] },

  // ---------------------------------------------------------- SUV and truck
  { id: "st-wheel", name: "Nine-Spoke Wheel, SportTruck, 20x9.0, Anthracite", cat: "wheels", fits: [{ v: "sporttruck", y: [2010, 2013] }], tags: ["wheel", "rims", "anthracite", "20 inch"] },
  { id: "st-sc-belt-front", name: "Supercharger Drive Belt, Front, 2010-13 Callaway SportTruck", cat: "supercharging", fits: [{ v: "sporttruck", y: [2010, 2013] }], tags: ["belt", "supercharger", "drive belt", "service item"] },
];

// Callaway Performance Center services (Old Lyme, CT and Temecula, CA).
export const services = {
  title: "Callaway Performance Center",
  where: "Old Lyme, Connecticut and Temecula, California",
  covers: "1987-2026 Corvettes, 1993-2024 Camaros, 2007-2026 Chevrolet and GMC trucks and SUVs, 2022-2026 Cadillac CT5-V Blackwings and every Callaway vehicle",
  list: [
    { key: "dct", label: "C8 dual-clutch transmission service", tags: ["dct", "dual clutch", "dual-clutch", "transmission service", "transmission fluid"] },
    { key: "maint", label: "GM-recommended maintenance", tags: ["oil change", "maintenance", "service", "fluids"] },
    { key: "forced", label: "Supercharger and turbocharger installs", tags: ["supercharger", "turbo", "turbocharger", "boost", "forced induction"] },
    { key: "exhaust", label: "Exhaust installs", tags: ["exhaust", "double-d"] },
    { key: "intake", label: "Intake and camshaft upgrades", tags: ["intake", "camshaft", "cam", "honker"] },
    { key: "fuel", label: "Fuel injector testing, cleaning and replacement", tags: ["fuel injector", "injectors", "misfire", "fuel"] },
    { key: "tune", label: "Powertrain calibration and tuning", tags: ["tune", "tuning", "calibration", "dyno", "ecu"] },
    { key: "cooling", label: "Cooling upgrades", tags: ["cooling", "overheating", "track", "radiator"] },
    { key: "chassis", label: "Suspension, brakes, wheels and tires", tags: ["suspension", "brakes", "alignment", "wheels", "tires", "coil-over"] },
    { key: "drivetrain", label: "Engine, transmission and rear axle work", tags: ["engine", "transmission", "rear axle", "gear", "swap"] },
    { key: "track", label: "Track-day setup, roll bars, seats and harnesses, driver coaching", tags: ["track", "roll bar", "harness", "seats", "coaching", "fuel cell"] },
  ],
};

// What the demo shows Callaway, side by side with how it works on their site today.
export const pains = [
  { today: "Store listings show a name and a photo, but no part number until you open the page", here: "Every part carries its Callaway part number, and you can search by it" },
  { today: "Fitment hides inside long names: RPO codes, engine calibration, diffuser panels, knob types", here: "Pick your car once, and each part says whether it fits, needs checking, or doesn't" },
  { today: "Install sheets sit on a separate page, matched by part number by hand", here: "The install sheet is on the part, and the assistant hands it over" },
  { today: "Twin Turbo parts need proof of ownership, checked by email for each order", here: "Ownership is checked once against the Owner Registry and remembered" },
  { today: "Technical questions go through a form and wait for a reply", here: "The assistant answers from the catalogue and hands harder ones to a tech with the car's details" },
  { today: "Performance Center work is booked by phone or email", here: "Customers request the work online, with the car and parts already attached" },
];

export const sampleQuestions = [
  "Which wastegate diaphragm fits my 1989 Twin Turbo?",
  "Will the Double-D exhaust fit a 2010 C6 Z06?",
  "Short throw shifter for a 2002 Corvette that keeps my knob",
  "Install sheet for 203.67.2501",
  "Serpentine belt 1990 CTTC",
  "Can you install a supercharger on my C8?",
];

// Numbered callouts on the hero's 3D engine view (like the numbered
// schematic on Callaway's C4 Twin Turbo store page). Each runs a search.
export const schematic = [
  { n: 1, label: "Air intake and filter", query: "air filter twin turbo" },
  { n: 2, label: "Intercooler hoses", query: "intercooler hose" },
  { n: 3, label: "Ram's horn connectors", query: "ram's horn" },
  { n: 4, label: "Wastegate and boost", query: "wastegate diaphragm" },
  { n: 5, label: "Gaskets", query: "gasket twin turbo" },
  { n: 6, label: "Belt drive and cooling", query: "serpentine belt water pump" },
];

export default {
  slug: "callaway",
  customer: { name: "Callaway Cars", short: "Callaway", site: "https://www.callawaycars.com/" },
  title: "Parts and service, made easy to find",
  lede:
    "A working Threadwire demo for Callaway Cars: the parts catalogue from callawaycars.com with search that understands cars, fitment by model and year, install sheets on every part, and an assistant that answers like a parts counter.",
  heroScene: "twinturbo",
  yearFamily: ["c4", "c5", "c6", "c7", "c8"],
  vehicles,
  trims,
  categories,
  synonyms,
  catalogue,
  services,
  pains,
  sampleQuestions,
  schematic,
  sourceNote:
    "Part names, part numbers, install sheets and services come from callawaycars.com, read in December 2026. A price or stock level appears only where Callaway's store showed one.",
};
