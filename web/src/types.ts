// Tipos de la API del Worker (vienen de la antigua app React Native, más los nuevos del Worker).
export interface Game {
  id: string;
  externalId: number;
  title: string;
  description: string;
  coverUrl: string;
  releaseDate: string | null;
  platforms: string[];
  genres: string[];
  timeToBeatHastly: number | null;
  timeToBeatNormally: number | null;
  timeToBeatCompletely: number | null;
}

export interface UserGame {
  id: string;
  gameId: string;
  status: GameStatus;
  priority: Priority | null;
  rating: number | null;
  notes: string | null;
  hoursPlayed: number | null;
  /** Tiendas donde lo tienes; [] = sin registrar. */
  stores: Store[];
  storeNote: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  game: Game;
}

export type GameStatus = 'WISHLIST' | 'OWNED' | 'PLAYING' | 'COMPLETED' | 'DROPPED';

export type Priority = 'HIGH' | 'MEDIUM' | 'LOW';

export type Store = 'STEAM' | 'EPIC' | 'GOG' | 'PLAYSTATION' | 'NINTENDO' | 'XBOX' | 'AMAZON' | 'UBISOFT' | 'EA' | 'BATTLENET' | 'ITCH' | 'OTHER';

export interface DashboardStats {
  total: number;
  WISHLIST: number;
  OWNED: number;
  PLAYING: number;
  COMPLETED: number;
  DROPPED: number;
  estimatedHoursRemaining: number;
}

export interface DealRecommendation {
  title: string;
  inLibrary: boolean;
  coverUrl: string | null;
  genres: string[];
  platforms: string[];
  deal: {
    currentPrice: number;
    regularPrice: number;
    discount: number;
    store: string;
    url: string;
  } | null;
}

export interface IGDBGameResult {
  id: number;
  name: string;
  summary?: string;
  cover?: { url: string };
  first_release_date?: number;
  platforms?: { name: string }[];
  genres?: { name: string }[];
  time_to_beat?: {
    hastily: number | null;
    normally: number | null;
    completely: number | null;
  } | null;
}

export interface WishlistDeal {
  title: string;
  coverUrl: string | null;
  genres: string[];
  currentPrice: number | null;
  regularPrice: number | null;
  discount: number | null;
  store: string | null;
  url: string | null;
}

/** Campos que acepta PATCH /api/games/:gameId. */
export interface GamePatch {
  status?: GameStatus;
  hoursPlayed?: number;
  rating?: number | null;
  notes?: string | null;
  priority?: Priority | null;
  stores?: Store[];
  storeNote?: string | null;
}
