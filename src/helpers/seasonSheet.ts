import { ThrowType } from '../models/enums.js';
import { getRankDisplayValue, Rank, ranksPerTier } from '../models/rank.js';
import type { HitCount } from '../models/schemas.js';
import { bullLocation, doubleBullLocation, isBoardLocation } from './dartboard.js';
import type { SeasonRow } from './seasonStatistics.js';

const dayMs = 86_400_000;
const weekMs = 7 * dayMs;

export type SeasonPhase = 'upcoming' | 'running' | 'ended';

export interface SeasonProgress {
	phase:          SeasonPhase;
	totalWeeks:     number;
	/** 1-based; 0 before the season starts, `totalWeeks` once it has ended. */
	currentWeek:    number;
	/** Whole days until the end, rounded up; 0 once it has ended. */
	daysLeft:       number;
	/** Whole days until the start, rounded up; 0 once it has started. */
	daysUntilStart: number;
}

/** Where `now` falls in the season, counted in weeks from the start date. */
export function getSeasonProgress(startDate: Date, endDate: Date, now: Date): SeasonProgress {
	const start = startDate.getTime();
	const end = endDate.getTime();
	const time = now.getTime();
	const totalWeeks = Math.max(1, Math.ceil((end - start) / weekMs));

	if (time < start) {
		return {
			phase:          'upcoming',
			totalWeeks,
			currentWeek:    0,
			daysLeft:       Math.ceil((end - time) / dayMs),
			daysUntilStart: Math.ceil((start - time) / dayMs),
		};
	}

	if (time >= end)
		return { phase: 'ended', totalWeeks, currentWeek: totalWeeks, daysLeft: 0, daysUntilStart: 0 };

	return {
		phase:          'running',
		totalWeeks,
		currentWeek:    Math.min(totalWeeks, Math.floor((time - start) / weekMs) + 1),
		daysLeft:       Math.ceil((end - time) / dayMs),
		daysUntilStart: 0,
	};
}

/** Band colours per rank tier, from the app's medal and accent palette. */
const tierColors: Partial<Record<Rank, string>> = {
	[Rank.Bronze]:      '#f1c69b',
	[Rank.Silver]:      '#f3f3f3',
	[Rank.Gold]:        '#fff3a6',
	[Rank.Platinum]:    '#a8dadc',
	[Rank.Diamond]:     '#7df9ff',
	[Rank.Master]:      '#ed807f',
	[Rank.Wizard]:      '#c9a8ff',
	[Rank.Mythic]:      '#ffb3de',
	[Rank.GlennMaster]: '#dff362',
	[Rank.Grandmaster]: '#f2d14e',
};

const unrankedColor = '#ffffff';

export interface SeasonRankThreshold {
	rank:       Rank;
	minimumMmr: number;
}

export interface SeasonFieldBand {
	label:        string;
	color:        string;
	widthPercent: number;
}

export interface SeasonFieldPin {
	row:         SeasonRow;
	/** 1-based standing. */
	position:    number;
	leftPercent: number;
	/** 0 and 2 sit above the band (near, far), 1 and 3 below it. */
	lane:        number;
}

export interface SeasonFieldTick {
	value:       number;
	leftPercent: number;
}

export interface SeasonFieldLayout {
	bands: SeasonFieldBand[];
	pins:  SeasonFieldPin[];
	ticks: SeasonFieldTick[];
}

export const seasonFieldLaneCount = 4;

/** Labels closer than this (in percent of the track) go to different lanes. */
const defaultMinimumGapPercent = 7;

const niceSteps = [ 10, 20, 25, 50, 100, 200, 250, 500, 1000 ];

function getTickStep(span: number): number {
	const target = span / 5;

	return niceSteps.find(step => step >= target) ?? niceSteps[niceSteps.length - 1]!;
}

/**
 * Places every row on an MMR track: tier bands from the season's thresholds, evenly spaced ticks, and a pin
 * per player. Rows must be sorted best first; pins keep that order and take the first lane whose previous
 * label is far enough away (or, when all are close, the lane with the most room).
 */
export function getSeasonFieldLayout(
	rows: readonly SeasonRow[],
	thresholds: readonly SeasonRankThreshold[],
	minimumGapPercent = defaultMinimumGapPercent,
): SeasonFieldLayout {
	if (!rows.length)
		return { bands: [], pins: [], ticks: [] };

	const mmrs = rows.map(row => row.mmr);
	const lowest = Math.min(...mmrs);
	const highest = Math.max(...mmrs);
	const padding = Math.max(25, (highest - lowest) * 0.04);
	const min = lowest - padding;
	const max = highest + padding;
	const span = max - min;
	const toPercent = (mmr: number): number => (mmr - min) / span * 100;

	const tiers = thresholds
		.filter(threshold => threshold.rank % ranksPerTier === 0)
		.toSorted((left, right) => left.minimumMmr - right.minimumMmr);
	const edges = [
		{ from: Number.NEGATIVE_INFINITY, label: 'Unranked', color: unrankedColor },
		...tiers.map(tier => ({
			from:  tier.minimumMmr,
			label: getRankDisplayValue(tier.rank),
			color: tierColors[tier.rank] ?? unrankedColor,
		})),
	];
	const bands = edges.flatMap((edge, index) => {
		const from = Math.max(edge.from, min);
		const to = Math.min(edges[index + 1]?.from ?? Number.POSITIVE_INFINITY, max);

		return to > from
			? [ { label: edge.label, color: edge.color, widthPercent: (to - from) / span * 100 } ]
			: [];
	});

	const step = getTickStep(span);
	const ticks: SeasonFieldTick[] = [];
	for (let value = Math.ceil(min / step) * step; value <= max; value += step)
		ticks.push({ value, leftPercent: toPercent(value) });

	const lastLeft: number[] = Array.from({ length: seasonFieldLaneCount }, () => Number.NEGATIVE_INFINITY);
	const pins = rows.map((row, index) => {
		const leftPercent = toPercent(row.mmr);
		const room = lastLeft.map(previous => Math.abs(leftPercent - previous));
		const freeLane = room.findIndex(distance => distance >= minimumGapPercent);
		const lane = freeLane >= 0 ? freeLane : room.indexOf(Math.max(...room));
		lastLeft[lane] = leftPercent;

		return { row, position: index + 1, leftPercent, lane };
	});

	return { bands, pins, ticks };
}

export type SeasonAimRing = 'single' | 'double' | 'triple' | 'bull';

/** One spot on the board a player hits, e.g. T20 or the bull. */
export interface SeasonAimSpot {
	/** 1–20, or 25 / 50 for the bulls. */
	number: number;
	ring:   SeasonAimRing;
	count:  number;
}

const aimRings: Partial<Record<ThrowType, SeasonAimRing>> = {
	[ThrowType.Single]: 'single',
	[ThrowType.Double]: 'double',
	[ThrowType.Triple]: 'triple',
};

/**
 * The spots a player hits most, best first. Singles cover both single areas of a number (hit counts don't say
 * which); the bulls count by location whatever the throw type. Rim and miss are not spots.
 */
export function getTopAimSpots(hits: readonly HitCount[], limit = 3): SeasonAimSpot[] {
	const spots: Map<string, SeasonAimSpot> = new Map();

	for (const hit of hits) {
		const isBull = hit.hitLocation === bullLocation || hit.hitLocation === doubleBullLocation;
		const ring = isBull ? 'bull' : aimRings[hit.throwType];
		if (!ring || !hit.count || !isBoardLocation(hit.hitLocation))
			continue;

		const key = `${ ring }:${ hit.hitLocation }`;
		const spot = spots.get(key) ?? { number: hit.hitLocation, ring, count: 0 };
		spot.count += hit.count;
		spots.set(key, spot);
	}

	return [ ...spots.values() ]
		.sort((left, right) => (right.count - left.count) || (left.number - right.number))
		.slice(0, limit);
}

/** "T20", "D16", "S5", "Bull", "Bullseye". */
export function formatAimSpot(spot: SeasonAimSpot): string {
	if (spot.ring === 'bull')
		return spot.number === doubleBullLocation ? 'Bullseye' : 'Bull';

	return `${ { single: 'S', double: 'D', triple: 'T' }[spot.ring] }${ spot.number }`;
}

/** The podium's lead ring is split into this many segments of `leadRingSegmentMmr` each. */
export const leadRingSegments = 6;
export const leadRingSegmentMmr = 250;
/** A lead of this many MMR fills the ring: 1,500. */
export const leadRingFullAt = leadRingSegments * leadRingSegmentMmr;

export type LeadLevel = 'tight' | 'clear' | 'dominant';

/** Under one ring segment (250) is tight, under three (750) clear, three or more dominant. */
export const getLeadLevel = (lead: number): LeadLevel =>
	lead >= 3 * leadRingSegmentMmr ? 'dominant' : lead >= leadRingSegmentMmr ? 'clear' : 'tight';

/** How far each row is ahead of the next one down, or undefined for the last row. */
export const getLeadsOverNext = (rows: readonly SeasonRow[]): (number | undefined)[] =>
	rows.map((row, index) => {
		const next = rows[index + 1];

		return next ? row.mmr - next.mmr : undefined;
	});
