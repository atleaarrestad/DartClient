import { describe, expect, it } from 'vitest';

import type { AchievementInstanceResponse } from '../models/achievementBuilderApi.js';
import { AchievementTier, RoundStatus } from '../models/enums.js';
import { Rank } from '../models/rank.js';
import type { MatchHistoryGame, PlayerResult } from '../models/schemas.js';
import {
	buildRaceChart,
	countByTier,
	getPlayerLineStyle,
	getRoundsPlayed,
	getUnlockedTiers,
	hasFinished,
	type RaceChartFrame,
	sortByTier,
} from './matchHistory.js';

const winnerId = '00000000-0000-0000-0000-00000000000a';
const runnerUpId = '00000000-0000-0000-0000-00000000000b';

function achievement(name: string, tier: AchievementTier): AchievementInstanceResponse {
	return {
		id:                  crypto.randomUUID(),
		templateId:          crypto.randomUUID(),
		templateVersionId:   crypto.randomUUID(),
		versionNumber:       1,
		seasonId:            crypto.randomUUID(),
		binding:             {},
		bindingHash:         'hash',
		renderedName:        name,
		renderedDescription: `${ name } description`,
		categoryId:          crypto.randomUUID(),
		categoryName:        'Scoring',
		categoryIsArchived:  false,
		achievementTier:     tier,
		evaluationPhase:     'Live',
	};
}

function result(userId: string, placement: number, achievements: AchievementInstanceResponse[] = []): PlayerResult {
	return {
		id:                     placement,
		userId,
		placement,
		totalScore:             0,
		averageScore:           0,
		overShoots:             0,
		roundsPlayed:           0,
		oldMMR:                 1000,
		newMMR:                 1010,
		oldRank:                Rank.Bronze,
		newRank:                Rank.Bronze,
		unlockedV2Achievements: achievements,
	};
}

const round = (roundIndex: number, cumulativePoints: number, roundStatus = RoundStatus.Valid) =>
	({ roundIndex, cumulativePoints, roundStatus });

function game(overrides: Partial<MatchHistoryGame> = {}): MatchHistoryGame {
	return {
		gameSessionId: '00000000-0000-0000-0000-000000000001',
		goal:          100,
		playerResults: [ result(winnerId, 1), result(runnerUpId, 2) ],
		playerRounds:  [
			{ playerId: runnerUpId, rounds: [ round(0, 30), round(1, 60), round(2, 90) ] },
			{
				playerId: winnerId,
				rounds:   [ round(0, 50), round(1, 50, RoundStatus.Overshoot), round(2, 100, RoundStatus.Victory) ],
			},
		],
		...overrides,
	};
}

// 100 wide plot, 100 high plot: x = round fraction * 100, y = 100 - points.
const frame: RaceChartFrame = { width: 100, height: 100, left: 0, right: 0, top: 0, bottom: 0 };

describe('buildRaceChart', () => {
	it('draws every player from zero, winner last so it is on top', () => {
		const chart = buildRaceChart(game(), frame);

		expect(chart.roundCount).toBe(3);
		expect(chart.lines.map(line => line.playerId)).toEqual([ runnerUpId, winnerId ]);
		expect(chart.lines[1]!.points).toBe('0,100 33.3,50 66.7,50 100,0');
		expect(chart.lines[1]!.style).toEqual(getPlayerLineStyle(0));
		expect(chart.lines[0]!.style).toEqual(getPlayerLineStyle(1));
	});

	it('marks overshoot rounds only', () => {
		const chart = buildRaceChart(game(), frame);

		expect(chart.lines[1]!.overshoots).toEqual([ { x: 66.7, y: 50 } ]);
		expect(chart.lines[0]!.overshoots).toEqual([]);
	});

	it('labels every round in short games and thins the labels in long ones', () => {
		expect(buildRaceChart(game(), frame).ticks.map(tick => tick.label)).toEqual([ 1, 2, 3 ]);

		const long = game({
			playerRounds: [ { playerId: winnerId, rounds: Array.from({ length: 20 }, (_, index) => round(index, index * 5)) } ],
		});
		expect(buildRaceChart(long, frame).ticks.map(tick => tick.label)).toEqual([ 1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20 ]);
	});

	it('keeps lines inside the plot when a score passes the goal', () => {
		const chart = buildRaceChart(game({ goal: 50 }), frame);

		expect(chart.lines[1]!.points).toBe('0,100 33.3,0 66.7,0 100,0');
	});
});

describe('getRoundsPlayed', () => {
	it('is the winner’s round count', () => {
		const winnerOnly = game({
			playerRounds: [
				{ playerId: winnerId, rounds: [ round(0, 100, RoundStatus.Victory) ] },
				{ playerId: runnerUpId, rounds: [ round(0, 10), round(1, 20) ] },
			],
		});

		expect(getRoundsPlayed(winnerOnly)).toBe(1);
	});
});

describe('achievements', () => {
	const unlocked = game({
		playerResults: [
			result(winnerId, 1, [
				achievement('Speedrun', AchievementTier.bronze),
				achievement('Bull finish', AchievementTier.gold),
			]),
			result(runnerUpId, 2),
			result('00000000-0000-0000-0000-00000000000c', 3, [ achievement('Hat trick', AchievementTier.silver) ]),
		],
	});

	it('sorts a player’s unlocks highest tier first without changing the original', () => {
		const original = unlocked.playerResults[0]!.unlockedV2Achievements;

		expect(sortByTier(original).map(item => item.renderedName)).toEqual([ 'Bull finish', 'Speedrun' ]);
		expect(original.map(item => item.renderedName)).toEqual([ 'Speedrun', 'Bull finish' ]);
	});

	it('counts unlocks per tier, highest tier first', () => {
		const achievements = [
			achievement('A', AchievementTier.bronze),
			achievement('B', AchievementTier.gold),
			achievement('C', AchievementTier.bronze),
		];

		expect(countByTier(achievements)).toEqual([
			{ tier: AchievementTier.gold, count: 1 },
			{ tier: AchievementTier.bronze, count: 2 },
		]);
		expect(countByTier([])).toEqual([]);
	});

	it('treats placement 0 as not finished', () => {
		expect(hasFinished(result(winnerId, 1))).toBe(true);
		expect(hasFinished(result(winnerId, 0))).toBe(false);
	});

	it('lists every unlocked tier, highest first', () => {
		expect(getUnlockedTiers(unlocked)).toEqual([ AchievementTier.gold, AchievementTier.silver, AchievementTier.bronze ]);
		expect(getUnlockedTiers(game())).toEqual([]);
	});
});
