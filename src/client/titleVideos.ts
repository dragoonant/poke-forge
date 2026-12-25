export interface TitleVideoEntry {
  id: string;
  label: string;
  leftCardId: string;
  rightCardId: string;
  src: string;
}

/**
 * Title-screen Pokémon battle video manifest.
 * Content-hashed URLs for the 3 Gemini-generated 720p anime battle loops.
 */
export const TITLE_VIDEOS: TitleVideoEntry[] = [
  {
    "id": "battle-1",
    "label": "Dragapult ex vs Mega Lucario ex",
    "leftCardId": "TWM-130",
    "rightCardId": "MEG-77",
    "src": "./video/battle-1.mp4?v=73ae321d"
  },
  {
    "id": "battle-2",
    "label": "Mega Venusaur ex vs Mega Rayquaza ex",
    "leftCardId": "MEG-3",
    "rightCardId": "DLR-84",
    "src": "./video/battle-2.mp4?v=bc4a9d1b"
  },
  {
    "id": "battle-3",
    "label": "Cynthia's Garchomp ex vs Greninja ex",
    "leftCardId": "DRI-104",
    "rightCardId": "TWM-106",
    "src": "./video/battle-3.mp4?v=7d139415"
  }
];
