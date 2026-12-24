import fs from 'node:fs';

const raw = JSON.parse(fs.readFileSync('docs/sources/cards-raw.json', 'utf8'));

const ACE_SPECS = new Set([
  'Neo Upper Energy',
  'Unfair Stamp',
  'Secret Box',
  'Scoop Up Cyclone',
  'Precious Trolley',
  "Hero's Cape",
  'Grand Tree',
  'Prime Catcher',
]);

const TERA_CARDS = new Set(['Dragapult ex', 'Teal Mask Ogerpon ex', 'Greninja ex', 'Wellspring Mask Ogerpon ex']);
const FUTURE_CARDS = new Set(['Iron Thorns ex', 'Iron Leaves ex']);

const TRAINER_SUMMARIES = {
  "Lillie's Determination": { id: 'lillies-determination', summary: 'Shuffle hand into deck, then draw 6 cards (8 if you have exactly 6 Prizes left).' },
  "Boss's Orders": { id: 'bosss-orders', summary: "Switch 1 of opponent's Benched Pokémon into their Active Spot." },
  'Crispin': { id: 'crispin', summary: 'Search deck for up to 2 Basic Energy of different types: 1 to hand, 1 attached to a Pokémon.' },
  "Rosa's Encouragement": { id: 'rosas-encouragement', summary: 'Only if you have more Prizes left than opponent: attach up to 2 Basic Energy from discard to 1 Stage 2 Pokémon.' },
  'Judge': { id: 'judge', summary: 'Both players shuffle their hands into their decks and draw 4 cards.' },
  'Buddy-Buddy Poffin': { id: 'buddy-buddy-poffin', summary: 'Search deck for up to 2 Basic Pokémon with 70 HP or less and put them on your Bench.' },
  'Poké Pad': { id: 'poke-pad', summary: 'Search deck for a non-Rule-Box Pokémon and put it into your hand.' },
  'Crushing Hammer': { id: 'crushing-hammer', summary: "Flip a coin; if heads, discard an Energy from 1 of opponent's Pokémon." },
  'Ultra Ball': { id: 'ultra-ball', summary: 'Discard 2 other cards from hand, then search deck for any Pokémon into hand.' },
  'Night Stretcher': { id: 'night-stretcher', summary: 'Return 1 Pokémon or Basic Energy from discard pile to your hand.' },
  'Unfair Stamp': { id: 'unfair-stamp', summary: 'ACE SPEC. Only if your Pokémon was KO’d last turn: both shuffle hands; you draw 5, opponent draws 2.' },
  'Risky Ruins': { id: 'risky-ruins', summary: 'Stadium: whenever a player benches a Basic non-Darkness Pokémon on their turn, place 2 damage counters on it.' },
  "Janine's Secret Art": { id: 'janines-secret-art', summary: 'Choose up to 2 Darkness Pokémon; attach a Basic Darkness Energy from deck to each. Active becomes Poisoned if chosen.' },
  "Black Belt's Training": { id: 'black-belts-training', summary: "Your attacks deal +40 damage to opponent's Active Pokémon ex this turn." },
  'Cyrano': { id: 'cyrano', summary: 'Search deck for up to 3 Pokémon ex and put them into your hand.' },
  "N's PP Up": { id: 'ns-pp-up', summary: "Attach 1 Basic Energy from discard to a Benched N's Pokémon." },
  'Secret Box': { id: 'secret-box', summary: 'ACE SPEC. Discard 3 other cards from hand; search deck for 1 Item, 1 Tool, 1 Supporter, and 1 Stadium.' },
  'Special Red Card': { id: 'special-red-card', summary: 'Only if opponent has 3 or fewer Prizes left: opponent shuffles hand to bottom of deck and draws 3.' },
  'Binding Mochi': { id: 'binding-mochi', summary: "Tool: if attached Pokémon is Poisoned, its attacks deal +40 damage to opponent's Active." },
  "Team Rocket's Watchtower": { id: 'team-rockets-watchtower', summary: 'Stadium: Colorless Pokémon in play have no Abilities.' },
  "N's Castle": { id: 'ns-castle', summary: "Stadium: N's Pokémon in play have 0 Retreat Cost." },
  'Gravity Mountain': { id: 'gravity-mountain', summary: 'Stadium: all Stage 2 Pokémon in play get -30 max HP.' },
  "Team Rocket's Petrel": { id: 'team-rockets-petrel', summary: 'Search deck for any Trainer card and put it into your hand.' },
  'Hilda': { id: 'hilda', summary: 'Search deck for 1 Evolution Pokémon and 1 Energy card into hand.' },
  'Fighting Gong': { id: 'fighting-gong', summary: 'Search deck for 1 Basic Fighting Energy or 1 Basic Fighting Pokémon into hand.' },
  'Premium Power Pro': { id: 'premium-power-pro', summary: "Your Fighting Pokémon's attacks deal +30 damage to opponent's Active this turn." },
  'Switch': { id: 'switch', summary: 'Switch your Active Pokémon with 1 of your Benched Pokémon.' },
  'Rare Candy': { id: 'rare-candy', summary: 'Evolve a Basic Pokémon directly to its Stage 2 from hand (not on Turn 1 or turn played).' },
  "Cynthia's Power Weight": { id: 'cynthias-power-weight', summary: "Tool: attached Cynthia's Pokémon gets +70 max HP." },
  'Battle Cage': { id: 'battle-cage', summary: "Stadium: prevent damage counters placed on Benched Pokémon by opponent's attacks or Abilities." },
  "Ethan's Adventure": { id: 'ethans-adventure', summary: "Search deck for up to 3 in any mix of Ethan's Pokémon and Basic Fire Energy into hand." },
  "Lana's Aid": { id: 'lanas-aid', summary: 'Return up to 3 in any mix of non-Rule-Box Pokémon and Basic Energy from discard to hand.' },
  'Kieran': { id: 'kieran', summary: "Choose 1: Switch your Active with Bench; OR your attacks deal +30 to opponent's Active Pokémon ex this turn." },
  'Redeemable Ticket': { id: 'redeemable-ticket', summary: 'Shuffle remaining Prizes to bottom of deck, then set that many new Prizes from top of deck.' },
  'Sacred Ash': { id: 'sacred-ash', summary: 'Shuffle up to 5 Pokémon from your discard pile into your deck.' },
  'Brave Bangle': { id: 'brave-bangle', summary: "Tool: if attached Pokémon has no Rule Box, its attacks deal +30 damage to opponent's Active Pokémon ex." },
  "Wally's Compassion": { id: 'wallys-compassion', summary: 'Heal all damage from 1 of your Mega Evolution Pokémon ex; if healed, return all Energy on it to hand.' },
  'Air Balloon': { id: 'air-balloon', summary: 'Tool: attached Pokémon has 2 less Retreat Cost.' },
  'Dawn': { id: 'dawn', summary: 'Search deck for 1 Basic, 1 Stage 1, and 1 Stage 2 Pokémon into hand.' },
  'Bug Catching Set': { id: 'bug-catching-set', summary: 'Look at top 7 cards of deck; take up to 2 Grass Pokémon / Basic Grass Energy into hand, shuffle rest back.' },
  'Tera Orb': { id: 'tera-orb', summary: 'Search deck for a Tera Pokémon into hand.' },
  'Scoop Up Cyclone': { id: 'scoop-up-cyclone', summary: 'ACE SPEC. Return 1 of your Pokémon and all attached cards to your hand.' },
  'Forest of Vitality': { id: 'forest-of-vitality', summary: 'Stadium: Grass Pokémon can evolve into Grass Pokémon on the turn played (except Turn 1).' },
  "Iris's Fighting Spirit": { id: 'iriss-fighting-spirit', summary: 'Discard 1 other card from hand, then draw until you have 6 cards in hand.' },
  "Brock's Scouting": { id: 'brocks-scouting', summary: 'Search deck for up to 2 Basic Pokémon OR 1 Evolution Pokémon into hand.' },
  "Team Rocket's Transceiver": { id: 'team-rockets-transceiver', summary: 'Search deck for a Team Rocket Supporter into hand.' },
  'Pokégear 3.0': { id: 'pokegear-30', summary: 'Look at top 7 cards of deck; take 1 Supporter into hand, shuffle rest back.' },
  'Precious Trolley': { id: 'precious-trolley', summary: 'ACE SPEC. Search deck for any number of Basic Pokémon and put them onto your Bench.' },
  'Energy Recycler': { id: 'energy-recycler', summary: 'Shuffle up to 5 Basic Energy from your discard pile into your deck.' },
  'Jamming Tower': { id: 'jamming-tower', summary: 'Stadium: all Pokémon Tools attached to Pokémon have no effect.' },
  'Energy Switch': { id: 'energy-switch', summary: 'Move 1 Basic Energy from 1 of your Pokémon to another of your Pokémon.' },
  'Adventure Lantern': { id: 'adventure-lantern', summary: 'Search deck for 1 Basic Fire Energy and 1 Basic Lightning Energy into hand.' },
  'Blowtorch': { id: 'blowtorch', summary: "Discard a Basic Fire Energy from hand to discard opponent's Tool, Special Energy, or Stadium in play." },
  "Hero's Cape": { id: 'heros-cape', summary: 'ACE SPEC Tool: attached Pokémon gets +100 max HP.' },
  'Legendary Pyroduct': { id: 'legendary-pyroduct', summary: 'Stadium: Evolution Pokémon in play have no Abilities.' },
  "AZ's Tranquility": { id: 'azs-tranquility', summary: 'Switch your Active with a Benched Pokémon; if a Pokémon ex moved to Bench, heal 80 from it.' },
  "Colress's Tenacity": { id: 'colresss-tenacity', summary: 'Search deck for 1 Stadium and 1 Energy card into hand.' },
  'Salvatore': { id: 'salvatore', summary: 'Search deck for an Evolution with no Abilities and evolve 1 of your Pokémon (even on turn played).' },
  'Grand Tree': { id: 'grand-tree', summary: 'ACE SPEC Stadium: once per turn, evolve a Basic to Stage 1 from deck, then optionally to Stage 2 from deck.' },
  "Ciphermaniac's Codebreaking": { id: 'ciphermaniacs-codebreaking', summary: 'Search deck for 2 cards, shuffle deck, and put them on top of deck in order.' },
  'Wondrous Patch': { id: 'wondrous-patch', summary: 'Attach 1 Basic Psychic Energy from discard to a Benched Psychic Pokémon.' },
  'Powerglass': { id: 'powerglass', summary: 'Tool: at end of turn after attacking, if attached Pokémon is Active, attach 1 Basic Energy from discard to it.' },
  'Academy at Night': { id: 'academy-at-night', summary: 'Stadium: once per turn, put 1 card from your hand onto the top of your deck.' },
  'Glass Trumpet': { id: 'glass-trumpet', summary: 'Only if you have a Tera Pokémon in play: attach 1 Basic Energy from discard to up to 2 Benched Colorless Pokémon.' },
  "Lillie's Pearl": { id: 'lillies-pearl', summary: "Tool: if attached Lillie's Pokémon is KO'd by opponent attack damage, they take 1 fewer Prize." },
  'Area Zero Underdepths': { id: 'area-zero-underdepths', summary: 'Stadium: players with a Tera Pokémon in play may have up to 8 Benched Pokémon.' },
  'Gwynn': { id: 'gwynn', summary: 'Discard up to 2 non-Rule-Box Pokémon from hand; draw 3 cards for each card discarded.' },
  'Strange Timepiece': { id: 'strange-timepiece', summary: 'Devolve 1 of your evolved Psychic Pokémon by returning Evolution card(s) to hand.' },
  'Prime Catcher': { id: 'prime-catcher', summary: "ACE SPEC. Switch 1 of opponent's Benched Pokémon to Active, then switch your Active with Bench." },
};

const ABILITY_MAP = {
  'Tera': { id: 'tera-bench', trigger: 'passive', summary: 'Prevents all attack damage dealt to this Pokémon while on the Bench.' },
  'Recon Directive': { id: 'recon-directive', trigger: 'activated', summary: 'Once per turn, look at top 2 cards of deck: take 1 to hand, put the other on bottom.' },
  'Adrena-Brain': { id: 'adrena-brain', trigger: 'activated', summary: "Once per turn, if Darkness Energy is attached, move up to 3 damage counters from 1 of your Pokémon to 1 opponent's Pokémon." },
  'Run Away Draw': { id: 'run-away-draw', trigger: 'activated', summary: 'Once per turn, draw 3 cards, then shuffle this Pokémon and all attached cards into your deck.' },
  'Last-Ditch Catch': { id: 'last-ditch-catch', trigger: 'on-bench-from-hand', oncePerTurnTag: 'last-ditch', summary: 'When played from hand to Bench, search deck for a Supporter into hand (1 Last-Ditch per turn).' },
  'Flip the Script': { id: 'flip-the-script', trigger: 'activated', oncePerTurnTag: 'flip-the-script', summary: 'Once per turn, if a Pokémon of yours was KO’d on opponent’s last turn, draw 3 cards.' },
  'Trade': { id: 'trade', trigger: 'activated', summary: 'Once per turn, discard 1 card from hand to draw 2 cards.' },
  'Subjugating Chains': { id: 'subjugating-chains', trigger: 'activated', oncePerTurnTag: 'subjugating-chains', summary: 'Once per turn, switch a Benched Darkness Pokémon (not Pecharunt ex) to Active and Poison it.' },
  "Champion's Call": { id: 'champions-call', trigger: 'activated', summary: "Once per turn, search deck for a Cynthia's Pokémon into hand." },
  'Cheer On to Glory': { id: 'cheer-on-to-glory', trigger: 'passive', summary: "Your Cynthia's Pokémon deal +30 damage to opponent's Active Pokémon." },
  'Damp': { id: 'damp', trigger: 'passive', summary: 'Pokémon in play lose Abilities that require self-KO.' },
  'Bonded by the Journey': { id: 'bonded-by-the-journey', trigger: 'activated', summary: "Once per turn, search deck for Ethan's Adventure into hand." },
  'Victory Cheer': { id: 'victory-cheer', trigger: 'passive', summary: "Your Evolution Fire Pokémon deal +10 damage to opponent's Active Pokémon." },
  'Flower Curtain': { id: 'flower-curtain', trigger: 'passive', summary: 'Prevents attack damage to your Benched non-Rule-Box Pokémon.' },
  'Heave-Ho Catcher': { id: 'heave-ho-catcher', trigger: 'on-evolve-from-hand', summary: "When evolved from hand, switch 1 of opponent's Benched Pokémon to Active." },
  'Lunar Cycle': { id: 'lunar-cycle', trigger: 'activated', oncePerTurnTag: 'lunar-cycle', summary: 'Once per turn, if Solrock is in play, discard a Basic Fighting Energy from hand to draw 3 cards.' },
  'ACE Nullifier': { id: 'ace-nullifier', trigger: 'passive', summary: 'While this Pokémon has a Tool attached, opponent cannot play ACE SPEC cards.' },
  'Teal Dance': { id: 'teal-dance', trigger: 'activated', summary: 'Once per turn, attach a Basic Grass Energy from hand to this Pokémon and draw 1 card.' },
  'Solar Transfer': { id: 'solar-transfer', trigger: 'activated', unlimited: true, summary: 'As often as you like during your turn, move a Basic Grass Energy between your Pokémon.' },
  'Festival Lead': { id: 'festival-lead', trigger: 'passive', summary: 'If Festival Grounds is in play, this Pokémon may attack twice per turn.' },
  'Ripening Charge': { id: 'ripening-charge', trigger: 'activated', summary: 'Once per turn, attach a Basic Grass Energy from hand to 1 of your Pokémon and heal 30 from it.' },
  'Wild Growth': { id: 'wild-growth', trigger: 'passive', summary: 'Each Basic Grass Energy attached to your Pokémon provides 2 Grass Energy (does not stack).' },
  'Sinister Surge': { id: 'sinister-surge', trigger: 'activated', summary: 'Once per turn, search deck for a Basic Darkness Energy, attach to a Benched Darkness Pokémon, and place 2 damage counters on it.' },
  'Attract Customers': { id: 'attract-customers', trigger: 'activated', summary: 'Once per turn while Active, look at top 6 cards of deck, take 1 Supporter into hand, shuffle rest back.' },
  'Metal Maker': { id: 'metal-maker', trigger: 'activated', summary: 'Once per turn, look at top 4 cards of deck, attach any Basic Metal Energy found to your Pokémon, put rest on bottom.' },
  'Metallic Signal': { id: 'metallic-signal', trigger: 'activated', summary: 'Once per turn, search deck for up to 2 Evolution Metal Pokémon into hand.' },
  'Run Errand': { id: 'run-errand', trigger: 'activated', oncePerTurnTag: 'run-errand', summary: 'Once per turn while Active, draw 2 cards (1 Run Errand per turn).' },
  "Ruler's Roar": { id: 'rulers-roar', trigger: 'on-bench-from-hand', summary: 'When played from hand to Bench, look at top 4 cards of deck, attach 1 Basic Energy found to this Pokémon, rest to bottom.' },
  'Excited Dive': { id: 'excited-dive', trigger: 'from-hand', summary: 'If in hand and you have a Colorless Mega Evolution ex in play, put this Pokémon directly onto your Bench.' },
  'Golden Flame': { id: 'golden-flame', trigger: 'activated', summary: "Once per turn, attach up to 2 Basic Fire Energy from hand to 1 Benched Ethan's Pokémon." },
  'Skyliner': { id: 'skyliner', trigger: 'passive', summary: 'Your Basic Pokémon in play have 0 Retreat Cost.' },
  'Initialization': { id: 'initialization', trigger: 'passive', summary: 'While Active, non-Future Rule-Box Pokémon in play have no Abilities.' },
  'Cursed Blast': { id: 'cursed-blast', trigger: 'activated', summary: "Place 5 (Dusclops) or 13 (Dusknoir) damage counters on 1 opponent's Pokémon, then this Pokémon is Knocked Out." },
  'Plasma Bane': { id: 'plasma-bane', trigger: 'passive', summary: "If opponent has any Colress card in discard, Trifrost costs only 1 Colorless Energy." },
  'Durable Body': { id: 'durable-body', trigger: 'passive', summary: 'If Knocked Out by attack damage, flip a coin; heads leaves this Pokémon at 10 HP.' },
  'Fairy Zone': { id: 'fairy-zone', trigger: 'passive', summary: "Opponent's Dragon Pokémon in play are Weak to Psychic (×2)." },
  'Memory Helix': { id: 'memory-helix', trigger: 'activated', summary: 'Use an affordable attack of any of your Benched Pokémon (ends your turn).' },
  'Rapid Vernier': { id: 'rapid-vernier', trigger: 'on-bench-from-hand', summary: 'When benched from hand, may switch to Active and move any Energy from other Pokémon to this Pokémon.' },
  'Snow Sink': { id: 'snow-sink', trigger: 'on-bench-from-hand', summary: 'When benched from hand, you may discard a Stadium in play.' },
  'Teleporter': { id: 'teleporter', trigger: 'activated', summary: 'Once per turn while Active, shuffle this Pokémon and attached cards into your deck.' },
  'Psychic Draw': { id: 'psychic-draw', trigger: 'on-evolve-from-hand', summary: 'When played from hand to evolve, draw 2 cards (Kadabra) or 3 cards (Alakazam).' },
};

function slugify(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const ATTACK_SUMMARY_OVERRIDES = {
  'phantom-dive': { summary: "Deals 200 to Active and places 6 damage counters across opponent's Bench as you choose." },
  'itchy-pollen': { summary: 'Deals 10; opponent cannot play Item cards on their next turn.' },
  'mind-bend': { summary: "Deals 60; opponent's Active becomes Confused." },
  'dig': { summary: 'Deals 30; flip coin, if heads prevent all attack damage and effects to this Pokémon next turn.' },
  'tenacious-tail': { summary: "Deals 60 × each of opponent's Pokémon ex in play." },
  'destructive-drill': { summary: "Deals 150; ignores effects on opponent's Active Pokémon.", ignoreDefenderEffects: true },
  'tuck-tail': { summary: 'Deals 60, then return this Pokémon and all attached cards to your hand.' },
  'cruel-arrow': { summary: "Deals 100 damage to 1 of opponent's Pokémon (no Weakness/Resistance on Bench).", targetsAnyOpponent: true },
  'night-joker': { summary: "Copy and use an attack of 1 of your Benched N's Pokémon." },
  'irritated-outburst': { summary: 'Deals 60 × each Prize card opponent has already taken.' },
  'shred': { summary: "Deals 70; ignores effects on opponent's Active Pokémon.", ignoreDefenderEffects: true },
  'rampaging-thunder': { summary: 'Deals 250; this Pokémon cannot attack on your next turn.' },
  'rock-hurl': { summary: 'Deals 20; ignores Resistance.', ignoreResistance: true },
  'corkscrew-dive': { summary: 'Deals 100; you may draw until you have 6 cards in hand.' },
  'draconic-buster': { summary: 'Deals 260; discard all Energy from this Pokémon.' },
  'raging-curse': { summary: "Deals 10 × each damage counter on your Benched Cynthia's Pokémon (ignores Weakness).", ignoreWeakness: true },
  'ember': { summary: 'Deals 30; discard 1 Energy from this Pokémon.' },
  'buddy-blast': { summary: "Deals 40 + 60 for each Ethan's Adventure in your discard pile." },
  'accelerating-stab': { summary: 'Deals 30; cannot use Accelerating Stab on your next turn.' },
  'aura-jab': { summary: 'Deals 130; attach up to 3 Basic Fighting Energy from discard to your Benched Pokémon.' },
  'mega-brave': { summary: 'Deals 270; cannot use Mega Brave on your next turn.' },
  'wild-press': { summary: 'Deals 210; this Pokémon also takes 70 self-damage.' },
  'cosmic-beam': { summary: 'Deals 70 (ignores Weakness/Resistance); fails if Lunatone is not on your Bench.', ignoreWeakness: true, ignoreResistance: true },
  'myriad-leaf-shower': { summary: 'Deals 30 + 30 for each Energy attached to both Active Pokémon.' },
  'bind-down': { summary: "Deals 10; defending Pokémon can't retreat on opponent's next turn." },
  'jungle-dump': { summary: 'Deals 240; heal 30 damage from this Pokémon.' },
  'traverse-time': { summary: 'Search deck for up to 3 in any mix of Grass Pokémon and Stadiums into hand.' },
  'wood-hammer': { summary: 'Deals 220; takes 30 self-damage.' },
  'jewel-breaker': { summary: "Deals 100 (+230 more if opponent's Active is a Tera Pokémon)." },
  'tumbling-attack': { summary: 'Deals 10 (+20 more on coin heads).' },
  'do-the-wave': { summary: 'Deals 20 × each of your Benched Pokémon.' },
  'syrup-storm': { summary: 'Deals 30 + 30 for each Grass Energy attached to all your Pokémon.' },
  'growl': { summary: "Defending Pokémon's attacks deal 20 less damage on opponent's next turn." },
  'push-down': { summary: "Deals 50; opponent switches their Active with a Benched Pokémon of their choice." },
  'reckless-charge': { summary: 'Deals 30; takes 10 self-damage.' },
  'greedy-fang': { summary: 'Deals 70; draw 2 cards.' },
  'hungry-jaws': { summary: 'Deals 120 (+150 more if this Pokémon has any damage counters on it).' },
  'call-for-family': { summary: 'Search deck for up to 2 Basic Pokémon onto your Bench.' },
  'iron-tackle': { summary: 'Deals 50; takes 10 self-damage.' },
  'bounce-back': { summary: 'Deals 60; opponent switches their Active with a Benched Pokémon of their choice.' },
  'metallic-hammer': { summary: 'Deals 150; you may discard 3 Metal Energy from this Pokémon for +150 damage.' },
  'undermine': { summary: "Deals 90; discard top 2 cards of opponent's deck." },
  'maximum-drilling': { summary: 'Deals 200 (+130 more if this Pokémon has at least 2 extra Energy attached).' },
  'protect-charge': { summary: 'Deals 150; this Pokémon takes 30 less attack damage on opponent’s next turn.' },
  'rapid-fire-combo': { summary: 'Deals 200 + 50 per coin heads until tails.' },
  'storm-emerald': { summary: 'Deals 50 × each Fire and Lightning Energy attached across your Pokémon.' },
  'talon-hunt': { summary: 'Deals 150; search deck for up to 2 cards into hand.' },
  'shining-feathers': { summary: 'Deals 160; heal 50 damage from each of your Pokémon.' },
  'eon-blade': { summary: 'Deals 200; this Pokémon cannot attack on your next turn.' },
  'volt-cyclone': { summary: 'Deals 140; move 1 Energy from this Pokémon to 1 of your Benched Pokémon.' },
  'collect': { summary: 'Draw 1 card.' },
  'summoning-jutsu': { summary: 'Search deck for up to 3 Pokémon into hand.' },
  'shinobi-blade': { summary: 'Deals 170; you may search deck for 1 card into hand.' },
  'mirage-barrage': { summary: "Discard 2 Energy from self; deal 120 damage to 2 of opponent's Pokémon." },
  'come-and-get-you': { summary: 'Put up to 3 Duskull from discard onto your Bench.' },
  'shadow-bind': { summary: "Deals 150; defending Pokémon can't retreat on opponent's next turn." },
  'resentful-refrain': { summary: "Deals 50 × each card in opponent's hand." },
  'absolute-snow': { summary: "Deals 150; opponent's Active becomes Asleep." },
  'jetting-blow': { summary: "Deals 120 to Active and 50 to 1 of opponent's Benched Pokémon." },
  'nebula-beam': { summary: 'Deals 210; ignores Weakness, Resistance, and defender effects.', ignoreWeakness: true, ignoreResistance: true, ignoreDefenderEffects: true },
  'dangle-tail': { summary: 'Return 1 Pokémon from your discard pile to hand.' },
  'seek-inspiration': { summary: 'Discard top card of deck; if non-Rule-Box Pokémon, copy and use 1 of its attacks.' },
  'trifrost': { summary: "Discard all Energy from self; deal 110 damage to up to 3 of opponent's Pokémon." },
  'ghostly-blow': { summary: "Deals 100 and places 5 damage counters on 1 of opponent's Benched Pokémon." },
  'hazardous-tail': { summary: "Deals 100, takes 70 self-damage; opponent's Active is Paralyzed and Poisoned." },
  'full-moon-rondo': { summary: 'Deals 20 + 20 for each Benched Pokémon on both sides.' },
  'thunder-raid': { summary: "Discard all Energy from self; deal 210 damage to 1 of opponent's Benched Pokémon ex." },
  'teleportation-burst': { summary: 'Deals 30; you may switch this Pokémon with 1 of your Benched Pokémon.' },
  'prism-edge': { summary: 'Deals 180; this Pokémon cannot attack on your next turn.' },
  'coordinated-throwing': { summary: 'Deals 20 × each of your Basic Pokémon in play.' },
  'icicle-loop': { summary: 'Deals 120; return 1 Energy attached to this Pokémon to your hand.' },
  'sob': { summary: "Deals 20; defending Pokémon can't retreat on opponent's next turn." },
  'torrential-pump': { summary: "Deals 100; may shuffle 3 Energy from self to deck to also deal 120 to 1 opponent's Bench." },
  'burst-roar': { summary: 'Discard your hand and draw 6 cards.' },
  'bellowing-thunder': { summary: 'Discard any number of Basic Energy from your Pokémon; deals 70 × cards discarded.' },
  'teleportation-attack': { summary: 'Deals 10; switch this Pokémon with 1 of your Benched Pokémon.' },
  'powerful-hand': { summary: "Places 2 damage counters on opponent's Active for each card in your hand." },
};

function mapSymbol(s) {
  if (s === '0') return null; // free attack (Budew)
  if (['G','R','W','L','P','F','D','M','N','C'].includes(s)) return s;
  return 'C';
}

function parseWRR(wrrText) {
  let weakness = null;
  let resistance = null;
  let retreatCost = 0;
  const wM = wrrText.match(/Weakness:\s*([A-Za-z]+)/i);
  if (wM && wM[1].toLowerCase() !== 'none') weakness = wM[1];
  const rM = wrrText.match(/Resistance:\s*([A-Za-z]+)/i);
  if (rM && rM[1].toLowerCase() !== 'none') resistance = rM[1];
  const retM = wrrText.match(/Retreat:\s*(\d+)/i);
  if (retM) retreatCost = Number(retM[1]);
  return { weakness, resistance, retreatCost };
}

function getTags(name) {
  const tags = [];
  if (TERA_CARDS.has(name)) tags.push('tera');
  if (ACE_SPECS.has(name)) tags.push('ace-spec');
  if (FUTURE_CARDS.has(name)) tags.push('future');
  if (name.startsWith("N's ")) tags.push('ns');
  if (name.startsWith("Cynthia's ")) tags.push('cynthias');
  if (name.startsWith("Ethan's ")) tags.push('ethans');
  if (name.startsWith("Lillie's ")) tags.push('lillies');
  if (name.includes('Team Rocket')) tags.push('team-rocket');
  return tags;
}

const cardDefs = [];
for (const c of raw.cards) {
  const tags = getTags(c.name);
  if (c.typeText.startsWith('Energy')) {
    const isBasic = c.typeText.includes('Basic');
    const SPECIAL_ENERGY_META = {
      'Rocky Fighting Energy': { provides: 'Fighting', summary: 'Provides 1 Fighting Energy. Prevents effects of opponent attacks done to attached Fighting Pokémon (not damage).' },
      'Neo Upper Energy': { provides: 'Colorless', summary: 'ACE SPEC. Provides 1 Colorless Energy, or 2 Energy of any type when attached to a Stage 2 Pokémon.' },
      'Ignition Energy': { provides: 'Colorless', summary: 'Provides 1 Colorless (or 3 Colorless on an Evolution Pokémon). Discarded at end of your turn.' },
      'Bubbly Water Energy': { provides: 'Water', summary: 'Provides 1 Water Energy. Attached Water Pokémon recovers from and is immune to Special Conditions.' },
      'Telepathic Psychic Energy': { provides: 'Psychic', summary: 'Provides 1 Psychic Energy. When attached from hand to a Psychic Pokémon, bench up to 2 Basic Psychic Pokémon from deck.' },
      'Boomerang Energy': { provides: 'Colorless', summary: 'Provides 1 Colorless Energy. Reattaches from discard if discarded by an attack effect of the attached Pokémon.' },
    };
    const spec = SPECIAL_ENERGY_META[c.name];
    const provides = isBasic ? c.name.replace(' Energy', '') : (spec ? spec.provides : 'Colorless');
    const specialEnergyId = isBasic ? undefined : slugify(c.name);
    const summary = isBasic ? `Provides 1 ${provides} Energy.` : (spec ? spec.summary : 'Special Energy.');
    cardDefs.push({
      id: c.key,
      set: c.set,
      number: c.number,
      name: c.name,
      supertype: 'Energy',
      regulationMark: c.regulationMark || undefined,
      source: c.sourceUrl,
      tags,
      energySubtype: isBasic ? 'Basic' : 'Special',
      provides,
      specialEnergyId,
      summary,
    });
  } else if (c.typeText.startsWith('Trainer')) {
    const subMatch = c.typeText.match(/Trainer\s*-\s*(Item|Supporter|Stadium|Tool|Pokémon Tool)/i);
    const rawSub = subMatch ? subMatch[1] : 'Item';
    const trainerSubtype = rawSub.includes('Tool') ? 'Tool' : rawSub;
    const tInfo = TRAINER_SUMMARIES[c.name];
    if (!tInfo) throw new Error(`Missing trainer summary for ${c.name}`);
    cardDefs.push({
      id: c.key,
      set: c.set,
      number: c.number,
      name: c.name,
      supertype: 'Trainer',
      regulationMark: c.regulationMark || undefined,
      source: c.sourceUrl,
      tags,
      trainerSubtype,
      trainerEffectId: tInfo.id,
      summary: tInfo.summary,
    });
  } else {
    const stageMatch = c.typeText.match(/(Basic|Stage 1|Stage 2)/i);
    const stage = stageMatch ? stageMatch[1].replace(' ', '') : 'Basic';
    const evoMatch = c.typeText.match(/Evolves from\s+(.+)$/i);
    const evolvesFrom = evoMatch ? evoMatch[1].trim() : undefined;
    const { weakness, resistance, retreatCost } = parseWRR(c.wrrText);
    const isMega = c.name.startsWith('Mega ') && c.name.endsWith(' ex');
    const isEx = c.name.endsWith(' ex');
    const ruleBox = isMega ? 'mega-ex' : isEx ? 'ex' : 'none';
    const prizes = isMega ? 3 : isEx ? 2 : 1;

    const abilities = c.abilities.map(a => {
      const m = ABILITY_MAP[a.name];
      if (!m) throw new Error(`Missing ability map for ${c.name} :: ${a.name}`);
      return {
        id: m.id,
        name: a.name,
        trigger: m.trigger,
        summary: m.summary,
        ...(m.oncePerTurnTag ? { oncePerTurnTag: m.oncePerTurnTag } : {}),
        ...(m.unlimited ? { unlimited: true } : {}),
      };
    });

    const attacks = c.attacks.map(a => {
      const id = slugify(a.name);
      const cost = a.cost.flatMap(s => [...s]).map(mapSymbol).filter(Boolean);
      const dmgNum = parseInt(a.damage || '0', 10) || 0;
      const mod = a.damage.endsWith('+') ? '+' : (a.damage.endsWith('×') || a.damage.endsWith('x')) ? '×' : '';
      const ov = ATTACK_SUMMARY_OVERRIDES[id] || {};
      return {
        id,
        name: a.name,
        cost,
        baseDamage: dmgNum,
        damageModifier: mod,
        summary: ov.summary || (dmgNum > 0 ? `Deals ${dmgNum} damage.` : a.text || 'Special effect.'),
        ...(ov.targetsAnyOpponent ? { targetsAnyOpponent: true } : {}),
        ...(ov.ignoreResistance ? { ignoreResistance: true } : {}),
        ...(ov.ignoreWeakness ? { ignoreWeakness: true } : {}),
        ...(ov.ignoreDefenderEffects ? { ignoreDefenderEffects: true } : {}),
      };
    });

    cardDefs.push({
      id: c.key,
      set: c.set,
      number: c.number,
      name: c.name,
      supertype: 'Pokemon',
      regulationMark: c.regulationMark || undefined,
      source: c.sourceUrl,
      tags,
      stage,
      evolvesFrom,
      hp: c.hp,
      energyType: c.pokemonType,
      weakness,
      resistance,
      retreatCost,
      ruleBox,
      prizes,
      abilities,
      attacks,
    });
  }
}

// Build 10 clean decks
const DECK_META = {
  'deck-284.html': { id: 'dragapult-ex', name: 'Dragapult ex', archetype: 'Spread & Tempo', primaryType: 'Dragon', featuredCardId: 'TWM-130', description: 'Stage 2 Tera Dragapult ex spreads 6 damage counters across the Bench alongside Drakloak draw and Munkidori damage manipulation.' },
  'deck-345.html': { id: 'mega-lucario-ex', name: 'Mega Lucario ex', archetype: 'Mega Fighting Aggro', primaryType: 'Fighting', featuredCardId: 'MEG-77', description: '340 HP Mega Lucario ex accelerates Fighting Energy from discard with Aura Jab and closes games with 270-damage Mega Brave.' },
  'deck-320.html': { id: 'ns-zoroark-ex', name: "N's Zoroark ex", archetype: 'Darkness Toolbox', primaryType: 'Darkness', featuredCardId: 'JTG-98', description: "N's Zoroark ex draws with Trade and copies Benched N's Zekrom's 250-damage Rampaging Thunder via Night Joker." },
  'deck-332.html': { id: 'cynthias-garchomp-ex', name: "Cynthia's Garchomp ex", archetype: 'Champion Beatdown', primaryType: 'Fighting', featuredCardId: 'DRI-104', description: "Cynthia's Gabite tutors your board while Roserade buffs damage and 400 HP Power Weight Garchomp ex sweeps." },
  'deck-333.html': { id: 'ethans-typhlosion', name: "Ethan's Typhlosion", archetype: 'Single-Prize Burn', primaryType: 'Fire', featuredCardId: 'DRI-34', description: "Quilava chains Ethan's Adventure into discard so single-prize Typhlosion hits massive Buddy Blast numbers for 1 Fire Energy." },
  'deck-346.html': { id: 'mega-venusaur-ex', name: 'Mega Venusaur ex', archetype: 'Grass Fortress', primaryType: 'Grass', featuredCardId: 'MEG-3', description: '380 HP Mega Venusaur ex shifts Grass Energy freely with Solar Transfer while Forest of Vitality accelerates evolutions.' },
  'deck-377.html': { id: 'mega-rayquaza-ex', name: 'Mega Rayquaza ex', archetype: 'Sky Sweep', primaryType: 'Colorless', featuredCardId: 'DLR-84', description: 'Mega Rayquaza ex, Talonflame ex, and Ethan’s Ho-Oh ex stack Fire and Lightning Energy for explosive Storm Emerald knockouts.' },
  'deck-354.html': { id: 'mega-sharpedo-ex', name: 'Mega Sharpedo ex', archetype: 'Darkness Frenzy', primaryType: 'Darkness', featuredCardId: 'PFL-61', description: 'Toxtricity Sinister Surge powers up Mega Sharpedo ex with damage counters so Hungry Jaws swings for 270 on turn 2.' },
  'deck-352.html': { id: 'hydrapple-ex', name: 'Hydrapple ex', archetype: 'Grass Ramp', primaryType: 'Grass', featuredCardId: 'SCR-14', description: 'Meganium Wild Growth doubles every Basic Grass Energy so Hydrapple ex Syrup Storm scales to one-shot anything.' },
  'deck-376.html': { id: 'mega-excadrill-ex', name: 'Mega Excadrill ex', archetype: 'Metal Overdrive', primaryType: 'Metal', featuredCardId: 'PBL-65', description: 'Metang Metal Maker floods the board with Metal Energy so Mega Excadrill ex fires 330-damage Maximum Drilling.' },
  'deck-350.html': { id: 'alakazam-dusknoir', name: 'Alakazam Dusknoir', archetype: 'Hand-Size & Cursed Blast', primaryType: 'Psychic', featuredCardId: 'MEG-56', description: 'Alakazam Psychic Draw builds huge hands for Powerful Hand damage counters backed by Dusknoir Cursed Blast bursts.' },
  'deck-287.html': { id: 'greninja-ex', name: 'Greninja ex', archetype: 'Tera Snipe & Mega Water', primaryType: 'Water', featuredCardId: 'TWM-106', description: 'Tera Greninja ex pairs Shinobi Blade tutoring and Mirage Barrage double-snipe with Mega Starmie ex and Grand Tree.' },
  'deck-322.html': { id: 'slowking-toolbox', name: 'Slowking Toolbox', archetype: 'Seek Inspiration Combo', primaryType: 'Psychic', featuredCardId: 'SCR-58', description: 'Academy at Night and Ciphermaniac stack Kyurem, Annihilape, and Zeraora on top of deck for Slowking Seek Inspiration.' },
  'deck-339.html': { id: 'basic-box', name: 'Basic Box', archetype: 'Tera & Raging Bolt Aggro', primaryType: 'Dragon', featuredCardId: 'TEF-123', description: 'Area Zero Underdepths 8-slot Bench fuels Raging Bolt ex, Wellspring Mask Ogerpon ex, and Iron Leaves ex beatdowns.' },
};

const deckDefs = raw.decks.map(d => {
  const meta = DECK_META[d.file];
  if (!meta) throw new Error(`Missing deck meta for ${d.file}`);
  return {
    ...meta,
    sourceUrl: d.sourceUrl || 'https://limitlesstcg.com/decks',
    fetchedDate: '2026-12-23',
    cards: d.entries.map(e => ({ cardId: e.key, count: e.count })),
  };
});

fs.writeFileSync(
  'src/data/cards.generated.ts',
  `// Auto-generated by tools/build-card-data.mjs from live Standard card sources (2026-12-23).\nimport type { CardDef } from '../engine/types';\n\nexport const CARDS_LIST: CardDef[] = ${JSON.stringify(cardDefs, null, 2)};\n`,
  'utf8'
);

fs.writeFileSync(
  'src/data/decks.generated.ts',
  `// Auto-generated by tools/build-card-data.mjs from Limitless TCG Standard decklists (2026-12-23).\nimport type { DeckDef } from '../engine/types';\n\nexport const DECKS_LIST: DeckDef[] = ${JSON.stringify(deckDefs, null, 2)};\n`,
  'utf8'
);

console.log(`Generated ${cardDefs.length} cards and ${deckDefs.length} Standard decks cleanly.`);
