import type {
	AchievementLegalHit,
	LastDartHint,
} from '../models/achievementBuilderApi.js';
import { AchievementTier, RoundStatus, ThrowType } from '../models/enums.js';
import type { PlayerRounds, Round } from '../models/schemas.js';
import { bullLocation, doubleBullLocation } from './dartboard.js';
import { defaultAchievementRewards } from './seasonDraft.js';

const LAST_THROW_INDEX = 2;

/** An unthrown dart slot, as the server defines it. */
export function isPlaceholderThrow(dartThrow: Round['dartThrows'][number]): boolean {
	return dartThrow.hitLocation === 0
		&& dartThrow.throwType === ThrowType.Single
		&& dartThrow.finalPoints === 0
		&& dartThrow.activatedModifiers.length === 0;
}

/**
 * A round that ended before its last dart: a bust, or a finish the win condition didn't
 * allow. Its empty slots are never thrown; play goes on in the next round.
 */
export function hasRoundEndedEarly(round: Round): boolean {
	return round.roundStatus === RoundStatus.Overshoot
		|| round.roundStatus === RoundStatus.WinConditionFailed;
}

/**
 * The round the player throws now: the first with an empty slot, passing over rounds that
 * ended early (a bust on the first or second dart leaves the rest of its slots empty).
 * Mirrors the server's LastDartWindow.
 */
export function findCurrentRound(player: PlayerRounds): Round | undefined {
	return player.rounds.find(round => !hasRoundEndedEarly(round) && round.dartThrows.some(isPlaceholderThrow));
}

/**
 * Mirrors the server's last-dart window for the round the hints were computed for, so
 * hints are hidden as soon as the local state moves on (dart 3 entered, a correction, a
 * bust) instead of waiting for the server to clear them.
 */
export function isLastDartWindowOpen(player: PlayerRounds, roundIndex: number): boolean {
	if (player.rounds.some(round => round.roundStatus === RoundStatus.Victory))
		return false;

	const current = findCurrentRound(player);
	if (!current || current.roundIndex !== roundIndex || current.dartThrows.length !== 3)
		return false;

	const throws = [ ...current.dartThrows ].sort((a, b) => a.throwIndex - b.throwIndex);

	return throws.every((dartThrow, index) =>
		index === LAST_THROW_INDEX ? isPlaceholderThrow(dartThrow) : !isPlaceholderThrow(dartThrow));
}

/**
 * The round whose last dart the player is about to throw, or undefined when that isn't the
 * case (fewer than two darts down, the round over, the game won). Hints are asked for then.
 */
export function getLastDartRoundIndex(player: PlayerRounds): number | undefined {
	const current = findCurrentRound(player);

	return current && isLastDartWindowOpen(player, current.roundIndex) ? current.roundIndex : undefined;
}

/**
 * Whether the dart at this position is the player's last dart and it is up now: the third
 * dart of the round whose first two are down. Achievements are only hinted for such a dart.
 */
export function isLastDartUp(player: PlayerRounds, position: { roundIndex: number; throwIndex: number; }): boolean {
	return position.throwIndex === 2 && getLastDartRoundIndex(player) === position.roundIndex;
}

/** A dart of a round: which round, and which of its three darts. */
export interface DartPosition {
	roundIndex: number;
	throwIndex: number;
}

/**
 * The dart the player throws next, as the server sees it (LastDartWindow.TryGetCurrentDart):
 * in the current round, the first empty slot, with every slot before it thrown and every slot
 * after it empty. None once the game is won, or when darts were entered out of order. Hints
 * are for this dart: wins, 69 and busts on every dart, achievements on the last.
 */
export function getUpDart(player: PlayerRounds): DartPosition | undefined {
	if (player.rounds.some(round => round.roundStatus === RoundStatus.Victory))
		return undefined;

	const current = findCurrentRound(player);
	if (!current || current.dartThrows.length !== 3)
		return undefined;

	const throws = [ ...current.dartThrows ].sort((a, b) => a.throwIndex - b.throwIndex);
	const next = throws.findIndex(isPlaceholderThrow);
	if (throws.slice(next).some(dartThrow => !isPlaceholderThrow(dartThrow)))
		return undefined;

	return { roundIndex: current.roundIndex, throwIndex: next };
}

/** Whether the dart at this position is the one the player throws next (see `getUpDart`). */
export function isDartUp(player: PlayerRounds, position: DartPosition): boolean {
	const up = getUpDart(player);

	return up?.roundIndex === position.roundIndex && up.throwIndex === position.throwIndex;
}

/**
 * How a hit reads to a player, where dart notation would mislead: the notation's "Bull" (50)
 * is the double bull, since players call the 25 the bull. Everything else reads as notation.
 */
export function describeHit(hit: AchievementLegalHit): string {
	return hit.hitLocation === doubleBullLocation && hit.throwType === ThrowType.Single
		? 'Double Bull'
		: formatHit(hit);
}

/** Dart notation: T20, D16, S5, 25, Bull, Rim, Miss. */
export function formatHit(hit: AchievementLegalHit): string {
	switch (hit.throwType) {
	case ThrowType.Rim:
		return 'Rim';
	case ThrowType.Miss:
		return 'Miss';
	}

	if (hit.hitLocation === doubleBullLocation)
		return 'Bull';

	if (hit.hitLocation === bullLocation)
		return '25';

	const prefix = hit.throwType === ThrowType.Triple
		? 'T'
		: hit.throwType === ThrowType.Double ? 'D' : 'S';

	return `${ prefix }${ hit.hitLocation }`;
}

const throwTypesByLetter: Readonly<Record<string, ThrowType>> = {
	S: ThrowType.Single,
	D: ThrowType.Double,
	T: ThrowType.Triple,
};

/** Reads dart notation back (the server sends hits this way), or undefined for anything else. */
export function parseHit(code: string): AchievementLegalHit | undefined {
	switch (code) {
	case 'Rim':
		return { hitLocation: 0, throwType: ThrowType.Rim };
	case 'Miss':
		return { hitLocation: 0, throwType: ThrowType.Miss };
	case 'Bull':
		return { hitLocation: doubleBullLocation, throwType: ThrowType.Single };
	case String(bullLocation):
		return { hitLocation: bullLocation, throwType: ThrowType.Single };
	}

	const match = /^([SDT])(\d{1,2})$/.exec(code);
	const hitLocation = Number(match?.[2]);

	return match && hitLocation >= 1 && hitLocation <= 20
		? { hitLocation, throwType: throwTypesByLetter[match[1]!]! }
		: undefined;
}

export type HitKind = 'single' | 'double' | 'treble' | 'outer-bull' | 'bull' | 'off-board';

/** Which part of the board a hit is, for colouring targets like the board itself. */
export function getHitKind(hit: AchievementLegalHit): HitKind {
	if (hit.throwType === ThrowType.Miss || hit.throwType === ThrowType.Rim)
		return 'off-board';

	if (hit.hitLocation === doubleBullLocation)
		return 'bull';

	if (hit.hitLocation === bullLocation)
		return 'outer-bull';

	return hit.throwType === ThrowType.Triple
		? 'treble'
		: hit.throwType === ThrowType.Double ? 'double' : 'single';
}

// ── Every target, with what it unlocks ──────────────────────────────────────

export interface HintSegment {
	hit:          AchievementLegalHit;
	/** Dart notation, e.g. T20, Bull, Rim. */
	key:          string;
	/** How many achievements this segment unlocks. */
	count:        number;
	highestTier?: AchievementTier;
	/** The hints (by position in the list) this segment unlocks. */
	hintIndexes:  number[];
}

const legalHit = (hitLocation: number, throwType: ThrowType): AchievementLegalHit => ({ hitLocation, throwType });

/** Every hit the server can suggest: 1 to 20 (treble, double, single), the bulls, the rim and a miss. */
const allTargets: readonly AchievementLegalHit[] = [
	...Array.from({ length: 20 }, (_, index) =>
		[ ThrowType.Triple, ThrowType.Double, ThrowType.Single ].map(type => legalHit(index + 1, type))).flat(),
	legalHit(doubleBullLocation, ThrowType.Single),
	legalHit(bullLocation, ThrowType.Single),
	legalHit(0, ThrowType.Rim),
	legalHit(0, ThrowType.Miss),
];

/** Which hints (by position in the list) each hit unlocks, by dart notation. Unknown codes are skipped. */
const indexHintsByHit = (hints: readonly LastDartHint[]): Map<string, { hit: AchievementLegalHit; hintIndexes: number[]; }> => {
	const byKey: Map<string, { hit: AchievementLegalHit; hintIndexes: number[]; }> = new Map();
	hints.forEach((hint, index) => hint.hits.forEach(code => {
		const hit = parseHit(code);
		if (!hit)
			return;

		const key = formatHit(hit);
		const entry = byKey.get(key) ?? { hit, hintIndexes: [] };
		if (!entry.hintIndexes.includes(index))
			entry.hintIndexes.push(index);

		byKey.set(key, entry);
	}));

	return byKey;
};

/** Every target on and off the board, by dart notation, marked by the hints it unlocks. */
export function buildHintTargets(hints: readonly LastDartHint[]): Map<string, HintSegment> {
	const byKey = indexHintsByHit(hints);

	return new Map(allTargets.map(hit => {
		const key = formatHit(hit);
		const hintIndexes = byKey.get(key)?.hintIndexes ?? [];

		return [
			key, {
				hit,
				key,
				hintIndexes,
				count:       hintIndexes.length,
				highestTier: getHighestTier(hintIndexes.map(index => hints[index]!)),
			},
		];
	}));
}

/** How many steps the colour of a lit segment has, from pale to strong. */
export const heatLevels = 4;

/**
 * How strongly to colour a segment that unlocks `count` achievements, from 1 (pale) to
 * `heatLevels` (strong), against `most`, the most any segment on the board unlocks.
 */
export function getHeatLevel(count: number, most: number): number {
	if (count <= 0 || most <= 0)
		return 0;

	return Math.min(heatLevels, Math.max(1, Math.ceil(count / most * heatLevels)));
}

// ── The best throw ───────────────────────────────────────────────────────────

/**
 * How likely a throw aimed at a kind of segment lands, relative to a single: easiest first,
 * single, treble, 25, bull, double. A single is big and forgiving; a treble is small but sits
 * inside the board; the bulls are small targets; a double is the hardest. Its risk is also in
 * where misses go (see `missFallbackChance`): a missed treble still lands in its number on
 * either side, a missed double only on the inside, otherwise on the wire or off the board.
 */
export const throwDifficulty: Readonly<Record<HitKind, number>> = {
	'single':     1,
	'treble':     0.3,
	'outer-bull': 0.25,
	'bull':       0.2,
	'double':     0.18,
	'off-board':  0.1,
};

/**
 * Where a dart that misses a treble, a double or the bull mostly lands instead, and how often
 * (on the same scale as `throwDifficulty`): a treble or double that misses usually stays in
 * the single of the same number, a missed bull often lands in the 25. Aiming there is also
 * worth that share of what the fallback unlocks.
 */
export const missFallbackChance: Readonly<Partial<Record<HitKind, number>>> = {
	treble: 0.55,
	double: 0.35,
	bull:   0.35,
};

/** Where a dart aimed at `hit` mostly lands when it misses, if anywhere in particular. */
export const getMissFallback = (hit: AchievementLegalHit): AchievementLegalHit | undefined => {
	switch (getHitKind(hit)) {
	case 'treble':
	case 'double':
		return { hitLocation: hit.hitLocation, throwType: ThrowType.Single };
	case 'bull':
		return { hitLocation: bullLocation, throwType: ThrowType.Single };
	default:
		return undefined;
	}
};

/** MMR per achievement tier; the season's own rewards, or the defaults. */
export type TierRewards = Readonly<Partial<Record<AchievementTier, number>>>;

/** What the outcomes of a dart are worth, besides the achievements in the hints. */
export interface ThrowValues {
	tierRewards?:   TierRewards;
	/** The darts that win the game, in dart notation. */
	victoryHits?:   readonly string[];
	/** The darts that leave the total on 69 when the season plays the 69 rule. */
	sixtyNineHits?: readonly string[];
}

export interface ThrowPayoff {
	hit:         AchievementLegalHit;
	key:         string;
	/** The hints (by position in the list) this throw unlocks. */
	hintIndexes: number[];
	/** What the achievements it unlocks are worth. */
	mmr:         number;
	/** It wins the game. */
	wins:        boolean;
	/**
	 * What aiming at it is worth in achievements: what hitting it unlocks times the chance of
	 * hitting it, plus the same for where a miss mostly lands instead.
	 */
	payoff:      number;
}

/**
 * Every throw worth aiming at for achievements, best first: the highest expected payoff, then
 * the one that unlocks more, then the easier one. A single that unlocks a few bronzes beats a
 * double that unlocks a gold; but a double that unlocks everything its single does and much
 * more is worth going for, since a miss usually still lands in that single. The darts that
 * win are in the list too, marked; winning itself is weighed by `planLastDart`, not here.
 */
export function rankThrows(hints: readonly LastDartHint[], values: ThrowValues = {}): ThrowPayoff[] {
	const { tierRewards = {}, victoryHits = [] } = values;
	const reward = (hint: LastDartHint): number => {
		const tier = hint.tier as AchievementTier;

		return tierRewards[tier] ?? defaultAchievementRewards[tier] ?? 0;
	};

	const byKey = indexHintsByHit(hints);
	for (const code of victoryHits) {
		const hit = parseHit(code);
		if (hit && !byKey.has(code))
			byKey.set(code, { hit, hintIndexes: [] });
	}

	const outcomes = new Map([ ...byKey ].map(([ key, { hit, hintIndexes } ]) => {
		const mmr = hintIndexes.reduce((total, index) => total + reward(hints[index]!), 0);
		const wins = victoryHits.includes(key);

		return [ key, { hit, hintIndexes, mmr, wins } ];
	}));
	const mmrOf = (hit: AchievementLegalHit | undefined): number =>
		hit ? outcomes.get(formatHit(hit))?.mmr ?? 0 : 0;

	return [ ...outcomes ]
		.map(([ key, { hit, hintIndexes, mmr, wins } ]) => {
			const kind = getHitKind(hit);
			const payoff = mmr * throwDifficulty[kind]
				+ mmrOf(getMissFallback(hit)) * (missFallbackChance[kind] ?? 0);

			return { hit, key, hintIndexes, mmr, wins, payoff };
		})
		.sort((left, right) =>
			right.payoff - left.payoff
			|| right.hintIndexes.length - left.hintIndexes.length
			|| throwDifficulty[getHitKind(right.hit)] - throwDifficulty[getHitKind(left.hit)]);
}

/** What to make of the last dart, and in which order; see `planLastDart`. */
export interface LastDartPlan {
	/** What to throw: the easiest dart that wins, or else the one worth the most in achievements. */
	main?:      ThrowPayoff;
	/** When `main` is a win: the throw worth the most in achievements, if that is another dart. */
	second?:    ThrowPayoff;
	/** The easiest dart that leaves the total on 69 (the 69 rule doubles the next round). */
	sixtyNine?: ThrowPayoff;
	/** The other throws that unlock achievements, best first. */
	others:     ThrowPayoff[];
}

/**
 * The easiest of these to hit (see `throwDifficulty`): a single, then a treble, the 25, the
 * bull, a double. A tie goes to the one that unlocks more, then to a miss over the rim.
 */
const easiest = (throws: readonly ThrowPayoff[]): ThrowPayoff | undefined =>
	throws.toSorted((left, right) =>
		throwDifficulty[getHitKind(right.hit)] - throwDifficulty[getHitKind(left.hit)]
		|| right.hintIndexes.length - left.hintIndexes.length
		|| Number(right.key === 'Miss') - Number(left.key === 'Miss'))[0];

/**
 * Winning matters most: when a dart wins, the easiest such dart is the one to throw. The throw
 * worth the most in achievements comes second, when it is another dart (a dart that doesn't
 * win, or a harder one that does). Without a win, that throw is the main one. Reaching 69 is
 * its own goal, its easiest dart kept apart.
 */
export function planLastDart(hints: readonly LastDartHint[], values: ThrowValues = {}): LastDartPlan {
	const { victoryHits = [], sixtyNineHits = [] } = values;
	const ranked = rankThrows(hints, values);
	const byKey = new Map(ranked.map(item => [ item.key, item ]));
	const payoffsOf = (codes: readonly string[]): ThrowPayoff[] => codes.flatMap(code => {
		const hit = parseHit(code);
		if (!hit)
			return [];

		const key = formatHit(hit);

		return [ byKey.get(key) ?? { hit, key, hintIndexes: [], mmr: 0, wins: false, payoff: 0 } ];
	});

	const rewarding = ranked.filter(item => item.hintIndexes.length > 0);
	const win = easiest(payoffsOf(victoryHits));
	const main = win ?? rewarding[0];
	const second = win && rewarding[0]?.key !== win.key ? rewarding[0] : undefined;

	return {
		main,
		second,
		sixtyNine: easiest(payoffsOf(sixtyNineHits)),
		others:    rewarding.filter(item => item !== main && item !== second),
	};
}

export function getHighestTier(hints: readonly LastDartHint[]): AchievementTier | undefined {
	return hints.reduce<AchievementTier | undefined>((highest, hint) => {
		const tier = hint.tier as AchievementTier;

		return highest === undefined || tier > highest ? tier : highest;
	}, undefined);
}

export interface HintGroup {
	/** "Score At Least 50 (Modified, Raw)" for achievements that differ only in brackets. */
	name:  string;
	hints: LastDartHint[];
}

const bracketPattern = /^(.*?)\s*\(([^)]*)\)$/;

/** Achievements as lines, joining names that differ only in brackets, in the server's order. */
export function groupByName(hints: readonly LastDartHint[]): HintGroup[] {
	const groups: Map<string, { kinds: string[]; hints: LastDartHint[]; }> = new Map();
	hints.forEach(hint => {
		const match = bracketPattern.exec(hint.name);
		const base = match?.[1] ?? hint.name;
		const group = groups.get(base) ?? { kinds: [], hints: [] };
		if (match)
			group.kinds.push(match[2]!);

		group.hints.push(hint);
		groups.set(base, group);
	});

	return [ ...groups.entries() ].map(([ base, group ]) => ({
		name: group.hints.length > 1 && group.kinds.length === group.hints.length
			? `${ base } (${ group.kinds.join(', ') })`
			: group.hints.length > 1 ? `${ base } ×${ group.hints.length }` : group.hints[0]!.name,
		hints: group.hints,
	}));
}
