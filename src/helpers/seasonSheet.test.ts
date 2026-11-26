import { describe, expect, it } from 'vitest';

import { ThrowType } from '../models/enums.js';
import { Rank } from '../models/rank.js';
import type { HitCount } from '../models/schemas.js';
import {
	formatAimSpot,
	getLeadLevel,
	getLeadsOverNext,
	getSeasonFieldLayout,
	getSeasonProgress,
	getTopAimSpots,
	leadRingFullAt,
	type SeasonRankThreshold,
} from './seasonSheet.js';
import type { SeasonRow } from './seasonStatistics.js';

const day = 86_400_000;
const start = new Date('2026-09-01T00:00:00Z');
const end = new Date('2026-12-20T00:00:00Z');

describe('getSeasonProgress', () => {
	it('counts the running week from the start date', () => {
		expect(getSeasonProgress(start, end, new Date(start.getTime() + 86 * day + 3600_000))).toEqual({
			phase:          'running',
			totalWeeks:     16,
			currentWeek:    13,
			daysLeft:       24,
			daysUntilStart: 0,
		});
		expect(getSeasonProgress(start, end, start).currentWeek).toBe(1);
	});

	it('reports upcoming and ended seasons', () => {
		expect(getSeasonProgress(start, end, new Date(start.getTime() - 2.5 * day))).toMatchObject({
			phase:          'upcoming',
			currentWeek:    0,
			daysUntilStart: 3,
		});
		expect(getSeasonProgress(start, end, end)).toMatchObject({
			phase:       'ended',
			currentWeek: 16,
			daysLeft:    0,
		});
	});

	it('never reports fewer than one week', () => {
		expect(getSeasonProgress(start, start, start).totalWeeks).toBe(1);
	});
});

const row = (alias: string, mmr: number): SeasonRow => ({ alias, mmr } as SeasonRow);

const thresholds: SeasonRankThreshold[] = [
	{ rank: Rank.Silver, minimumMmr: 1200 },
	{ rank: Rank.Silver1, minimumMmr: 1250 },
	{ rank: Rank.Gold, minimumMmr: 1350 },
	{ rank: Rank.Platinum, minimumMmr: 1500 },
	{ rank: Rank.Bronze, minimumMmr: 0 },
];

describe('getSeasonFieldLayout', () => {
	it('is empty without players', () => {
		expect(getSeasonFieldLayout([], thresholds)).toEqual({ bands: [], pins: [], ticks: [] });
	});

	it('builds one band per tier inside the padded MMR range', () => {
		const layout = getSeasonFieldLayout([ row('a', 1520), row('b', 1300) ], thresholds);

		// Range 1275-1545 (25 MMR padding each side).
		expect(layout.bands.map(band => band.label)).toEqual([ 'Silver', 'Gold', 'Platinum' ]);
		expect(layout.bands.map(band => Math.round(band.widthPercent * 10) / 10)).toEqual([ 27.8, 55.6, 16.7 ]);
		expect(layout.bands.reduce((total, band) => total + band.widthPercent, 0)).toBeCloseTo(100);
	});

	it('falls back to an unranked band below the lowest threshold', () => {
		const layout = getSeasonFieldLayout([ row('a', 500) ], [ { rank: Rank.Gold, minimumMmr: 1350 } ]);

		expect(layout.bands).toEqual([ { label: 'Unranked', color: '#ffffff', widthPercent: 100 } ]);
	});

	it('pins players in order and spreads close neighbours over lanes', () => {
		const layout = getSeasonFieldLayout(
			[ row('a', 2000), row('b', 1990), row('c', 1980), row('d', 1500), row('e', 1495) ],
			thresholds,
		);

		expect(layout.pins.map(pin => [ pin.row.alias, pin.position, pin.lane ])).toEqual([
			[ 'a', 1, 0 ],
			[ 'b', 2, 1 ],
			[ 'c', 3, 2 ],
			[ 'd', 4, 0 ],
			[ 'e', 5, 1 ],
		]);
		expect(layout.pins[0]!.leftPercent).toBeGreaterThan(layout.pins[3]!.leftPercent);
	});

	it('places ticks on round values inside the range', () => {
		const layout = getSeasonFieldLayout([ row('a', 2140), row('b', 1240) ], thresholds);

		// Range 1204-2176, step 200 (the first nice step above a fifth of the span).
		expect(layout.ticks.map(tick => tick.value)).toEqual([ 1400, 1600, 1800, 2000 ]);
		expect(layout.ticks.every(tick => tick.leftPercent >= 0 && tick.leftPercent <= 100)).toBe(true);
	});
});

const hit = (hitLocation: number, throwType: ThrowType, count: number): HitCount =>
	({ hitLocation, throwType, count } as HitCount);

describe('getTopAimSpots', () => {
	it('ranks spots by ring and number and leaves out rim and miss', () => {
		const spots = getTopAimSpots([
			hit(20, ThrowType.Single, 40),
			hit(20, ThrowType.Triple, 55),
			hit(0, ThrowType.Miss, 500),
			hit(0, ThrowType.Rim, 90),
			hit(5, ThrowType.Single, 30),
			hit(20, ThrowType.Single, 20),
			hit(1, ThrowType.Double, 2),
		]);

		expect(spots).toEqual([
			{ number: 20, ring: 'single', count: 60 },
			{ number: 20, ring: 'triple', count: 55 },
			{ number: 5, ring: 'single', count: 30 },
		]);
		expect(spots.map(formatAimSpot)).toEqual([ 'S20', 'T20', 'S5' ]);
	});

	it('counts the bulls by location whatever the throw type', () => {
		const spots = getTopAimSpots([
			hit(25, ThrowType.Single, 10),
			hit(25, ThrowType.Double, 5),
			hit(50, ThrowType.Double, 12),
		], 5);

		expect(spots).toEqual([
			{ number: 25, ring: 'bull', count: 15 },
			{ number: 50, ring: 'bull', count: 12 },
		]);
		expect(spots.map(formatAimSpot)).toEqual([ 'Bull', 'Bullseye' ]);
	});

	it('breaks ties on the lower number and skips empty counts', () => {
		expect(getTopAimSpots([ hit(19, ThrowType.Single, 3), hit(3, ThrowType.Single, 3), hit(7, ThrowType.Single, 0) ]))
			.toEqual([ { number: 3, ring: 'single', count: 3 }, { number: 19, ring: 'single', count: 3 } ]);
	});
});

describe('leads', () => {
	it('measures each row against the next one down', () => {
		expect(getLeadsOverNext([ row('a', 2140), row('b', 2015), row('c', 1938) ])).toEqual([ 125, 77, undefined ]);
		expect(getLeadsOverNext([])).toEqual([]);
	});

	it('names how comfortable a lead is', () => {
		expect([ 0, 249, 250, 749, 750, 2000 ].map(getLeadLevel))
			.toEqual([ 'tight', 'tight', 'clear', 'clear', 'dominant', 'dominant' ]);
		expect(leadRingFullAt).toBe(1500);
	});
});
