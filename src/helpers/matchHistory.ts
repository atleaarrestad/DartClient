import type { AchievementInstanceResponse } from '../models/achievementBuilderApi.js';
import { AchievementTier, RoundStatus } from '../models/enums.js';
import type { MatchHistoryGame, PlayerResult } from '../models/schemas.js';

/** How a player is drawn in the race chart; colour and dash both differ, so neither is needed alone. */
export interface PlayerLineStyle {
	color:  string;
	/** SVG stroke-dasharray; empty for a solid line. */
	dash:   string;
	/** CSS border-style for the legend swatch. */
	swatch: 'solid' | 'dashed' | 'dotted';
}

const playerLineStyles: readonly PlayerLineStyle[] = [
	{ color: '#000000', dash: '', swatch: 'solid' },
	{ color: '#b35400', dash: '8 5', swatch: 'dashed' },
	{ color: '#2f62c9', dash: '2 5', swatch: 'dotted' },
	{ color: '#8a3fb0', dash: '12 4 3 4', swatch: 'dashed' },
	{ color: '#0a7a2f', dash: '4 3', swatch: 'dashed' },
];

/** The style of the player at `placementIndex` (0 = winner). */
export function getPlayerLineStyle(placementIndex: number): PlayerLineStyle {
	return playerLineStyles[placementIndex % playerLineStyles.length]!;
}

export interface RaceChartFrame {
	width:  number;
	height: number;
	left:   number;
	right:  number;
	top:    number;
	bottom: number;
}

export const defaultRaceChartFrame: RaceChartFrame = {
	width:  640,
	height: 250,
	left:   40,
	right:  20,
	top:    20,
	bottom: 30,
};

export interface RaceChartPoint { x: number; y: number; }

export interface RaceChartLine {
	playerId:   string;
	style:      PlayerLineStyle;
	/** SVG polyline points, starting at 0 points before round 1. */
	points:     string;
	overshoots: RaceChartPoint[];
}

export interface RaceChart {
	frame:      RaceChartFrame;
	goal:       number;
	goalY:      number;
	baseY:      number;
	roundCount: number;
	ticks:      { x: number; label: number; }[];
	/** Winner last, so the winning line is drawn on top. */
	lines:      RaceChartLine[];
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

function getTickStep(roundCount: number): number {
	if (roundCount <= 12)
		return 1;

	return roundCount <= 24 ? 2 : 5;
}

/** Running score per round for every player of a finished game, scaled into `frame`. */
export function buildRaceChart(game: MatchHistoryGame, frame: RaceChartFrame = defaultRaceChartFrame): RaceChart {
	const roundsByPlayer = new Map(game.playerRounds.map(player => [ player.playerId, player.rounds ]));
	const roundCount = Math.max(1, ...game.playerRounds.map(player => player.rounds.length));
	const highest = Math.max(0, ...game.playerRounds.flatMap(player => player.rounds.map(round => round.cumulativePoints)));
	const goal = game.goal > 0 ? game.goal : Math.max(1, highest);

	const plotWidth = frame.width - frame.left - frame.right;
	const baseY = frame.height - frame.bottom;
	const plotHeight = baseY - frame.top;
	const x = (roundIndex: number): number => round1(frame.left + ((roundIndex + 1) / roundCount) * plotWidth);
	const y = (points: number): number => round1(baseY - (Math.min(points, goal) / goal) * plotHeight);

	const lines = game.playerResults.map((result, placementIndex): RaceChartLine => {
		const rounds = roundsByPlayer.get(result.userId) ?? [];
		const roundPoints = rounds.map((round, index) => `${ x(index) },${ y(round.cumulativePoints) }`);

		return {
			playerId:   result.userId,
			style:      getPlayerLineStyle(placementIndex),
			points:     [ `${ frame.left },${ baseY }`, ...roundPoints ].join(' '),
			overshoots: rounds.flatMap((round, index) => round.roundStatus === RoundStatus.Overshoot
				? [ { x: x(index), y: y(round.cumulativePoints) } ]
				: []),
		};
	});

	const step = getTickStep(roundCount);
	const ticks = Array.from({ length: roundCount }, (_, index) => index)
		.filter(index => (index + 1) % step === 0 || index === 0)
		.map(index => ({ x: x(index), label: index + 1 }));

	return { frame, goal, goalY: frame.top, baseY, roundCount, ticks, lines: lines.reverse() };
}

/** The round count of the winner, or of the longest player when nobody won. */
export function getRoundsPlayed(game: MatchHistoryGame): number {
	const winner = game.playerResults[0];
	const winnerRounds = game.playerRounds.find(player => player.playerId === winner?.userId)?.rounds.length;

	return winnerRounds ?? Math.max(0, ...game.playerRounds.map(player => player.rounds.length));
}

const byTierThenName = (a: AchievementInstanceResponse, b: AchievementInstanceResponse): number =>
	b.achievementTier - a.achievementTier || a.renderedName.localeCompare(b.renderedName);

/** A copy, highest tier first, then by name. */
export function sortByTier(achievements: readonly AchievementInstanceResponse[]): AchievementInstanceResponse[] {
	return [ ...achievements ].sort(byTierThenName);
}

/** How many achievements of each tier, highest tier first, empty tiers left out. */
export function countByTier(
	achievements: readonly AchievementInstanceResponse[],
): { tier: AchievementTier; count: number; }[] {
	const counts: Map<AchievementTier, number> = new Map();
	for (const achievement of achievements) {
		const tier = achievement.achievementTier as AchievementTier;
		counts.set(tier, (counts.get(tier) ?? 0) + 1);
	}

	return [ ...counts ]
		.sort(([ a ], [ b ]) => b - a)
		.map(([ tier, count ]) => ({ tier, count }));
}

/** Placement 0 means the player never reached the goal (the round limit ended the game). */
export function hasFinished(result: PlayerResult): boolean {
	return result.placement > 0;
}

/** Every tier unlocked in the game, highest first, one entry per achievement. */
export function getUnlockedTiers(game: MatchHistoryGame): AchievementTier[] {
	return game.playerResults
		.flatMap(result => result.unlockedV2Achievements.map(achievement => achievement.achievementTier as AchievementTier))
		.sort((a, b) => b - a);
}
