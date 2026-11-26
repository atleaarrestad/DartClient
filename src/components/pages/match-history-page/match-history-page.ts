import '../../aa-loading-state/aa-loading-state.js';
import '../../match-history/aa-match-race-chart.js';
import '../../rank-display/aa-rank-display.js';
import '../../../ui/button/aa-button.js';
import '../../../ui/empty-state/aa-empty-state.js';
import '../../../ui/error-state/aa-error-state.js';
import '../../../ui/page-header/aa-page-header.js';

import { html, LitElement, nothing, type TemplateResult, unsafeCSS } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { container } from 'tsyringe';

import { getAchievementTierIcon } from '../../../helpers/achievementHelper.js';
import { getErrorMessage } from '../../../helpers/getErrorMessage.js';
import {
	countByTier,
	getRoundsPlayed,
	getUnlockedTiers,
	hasFinished,
	sortByTier,
} from '../../../helpers/matchHistory.js';
import type { AchievementInstanceResponse } from '../../../models/achievementBuilderApi.js';
import { AchievementTier } from '../../../models/enums.js';
import type { MatchHistoryGame, PlayerResult } from '../../../models/schemas.js';
import { GameService } from '../../../services/gameService.js';
import { UserService } from '../../../services/userService.js';
import { sharedStyles } from '../../../styles/shared-styles.js';
import pageStyles from './match-history-page.css?inline';

/** How many tier icons a folded game shows before the count takes over. */
const maxFoldedTierIcons = 4;

const tierName = (tier: AchievementTier): string => {
	const name = AchievementTier[tier] as string | undefined;

	return name ? name[0]!.toUpperCase() + name.slice(1) : 'Achievement';
};

/** Width of the unlocked-achievements card, also used to keep it inside the window. */
const unlockCardWidth = 320;
const unlockCardMargin = 8;

interface UnlockCard {
	key:          string;
	playerId:     string;
	achievements: AchievementInstanceResponse[];
	left:         number;
	/** Set when the card opens below the badges. */
	top?:         number;
	/** Set when the card opens above them (not enough room below). */
	bottom?:      number;
}

const formatAverage = (value: number): string => value.toFixed(1);

const formatSigned = (value: number): string => (value > 0 ? `+${ value }` : `${ value }`);

/**
 * The last 10 finished games, newest first, without dates or times. Open a game to see the
 * race to the goal, the standings and the achievements each player unlocked.
 */
@customElement('match-history-page')
export class MatchHistoryPage extends LitElement {

	private readonly gameService = container.resolve(GameService);
	private readonly userService = container.resolve(UserService);
	private loadGeneration = 0;

	@state() private games:       MatchHistoryGame[] = [];
	@state() private playerNames: Map<string, string> = new Map();
	@state() private loading = true;
	@state() private loadError = '';
	/** The open game; the newest one starts open. */
	@state() private openGameId:  string | null = null;
	/** The achievements card shown while a player's badges are hovered, focused or tapped. */
	@state() private unlockCard:  UnlockCard | null = null;
	private readonly hideUnlockCard = (): void => {
		this.unlockCard = null;
		window.removeEventListener('scroll', this.hideUnlockCard, true);
		window.removeEventListener('resize', this.hideUnlockCard);
	};

	override connectedCallback(): void {
		super.connectedCallback();
		void this.load();
	}

	override disconnectedCallback(): void {
		super.disconnectedCallback();
		this.loadGeneration++;
		this.hideUnlockCard();
	}

	private async load(): Promise<void> {
		const generation = ++this.loadGeneration;
		this.loading = true;
		this.loadError = '';

		try {
			const [ games, users ] = await Promise.all([
				this.gameService.getMatchHistory(),
				this.userService.getAllUsers(),
			]);
			if (generation !== this.loadGeneration)
				return;

			this.games = games;
			this.playerNames = new Map(users.map(user => [ user.id, user.alias || user.name ]));
			this.openGameId = games[0]?.gameSessionId ?? null;
		}
		catch (error) {
			if (generation !== this.loadGeneration)
				return;

			console.error(error);
			this.loadError = getErrorMessage(error, "Couldn't load the match history.");
		}
		finally {
			if (generation === this.loadGeneration)
				this.loading = false;
		}
	}

	private nameOf(userId: string): string {
		return this.playerNames.get(userId) ?? 'Unknown player';
	}

	private toggleGame(gameId: string): void {
		this.openGameId = this.openGameId === gameId ? null : gameId;
		this.hideUnlockCard();
	}

	private showUnlockCard(event: Event, key: string, player: PlayerResult): void {
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const left = Math.max(
			unlockCardMargin,
			Math.min(rect.left, window.innerWidth - unlockCardWidth - unlockCardMargin),
		);
		const roomBelow = window.innerHeight - rect.bottom;
		const opensBelow = roomBelow >= 240 || roomBelow >= rect.top;

		this.unlockCard = {
			key,
			playerId:     player.userId,
			achievements: sortByTier(player.unlockedV2Achievements),
			left,
			...(opensBelow
				? { top: rect.bottom + 6 }
				: { bottom: window.innerHeight - rect.top + 6 }),
		};
		// A fixed card would drift away from its badges, so it closes instead.
		window.addEventListener('scroll', this.hideUnlockCard, true);
		window.addEventListener('resize', this.hideUnlockCard);
	}

	private handleBadgesKeyDown(event: KeyboardEvent): void {
		if (event.key === 'Escape')
			this.hideUnlockCard();
	}

	override render(): TemplateResult {
		return html`
			<aa-loading-state ?loading=${ this.loading } label="Loading match history">
				${ this.loading ? null : this.renderContent() }
			</aa-loading-state>
		`;
	}

	private renderContent(): TemplateResult {
		return html`
			<section class="page-shell">
				<aa-page-header>
					<span slot="title">Match history</span>
					<span slot="description">The last ${ this.games.length || 10 } games, newest first.</span>
				</aa-page-header>

				${ this.renderBody() }
				${ this.renderUnlockCard() }
			</section>
		`;
	}

	private renderBody(): TemplateResult {
		if (this.loadError) {
			return html`
				<aa-error-state class="load-error" heading="Unable to load match history" message=${ this.loadError }>
					<i slot="icon" class="fa-solid fa-triangle-exclamation"></i>
					<aa-button slot="actions" variant="primary" @click=${ () => void this.load() }>Try again</aa-button>
				</aa-error-state>
			`;
		}

		if (this.games.length === 0) {
			return html`
				<aa-empty-state class="empty">
					<i slot="icon" class="fa-solid fa-bullseye"></i>
					<span slot="title">No finished games yet</span>
					Finished games show up here, newest first.
				</aa-empty-state>
			`;
		}

		return html`
			<ol class="timeline">
				${ this.games.map((game, index) => this.renderGame(game, index === 0)) }
			</ol>
		`;
	}

	private renderGame(game: MatchHistoryGame, latest: boolean): TemplateResult {
		const open = this.openGameId === game.gameSessionId;
		const detailId = `game-${ game.gameSessionId }`;
		const [ winner, ...others ] = game.playerResults;
		const rounds = getRoundsPlayed(game);

		return html`
			<li class="game" ?data-open=${ open }>
				<span class="dot" aria-hidden="true"></span>
				<button
					type="button"
					class="game-toggle"
					aria-expanded=${ open ? 'true' : 'false' }
					aria-controls=${ detailId }
					@click=${ () => this.toggleGame(game.gameSessionId) }
				>
					${ latest ? html`<span class="latest">Latest</span>` : nothing }
					${ open
						? html`<span class="summary"><strong>${ game.playerResults.length }-player game</strong></span>`
						: this.renderFoldedSummary(winner, others, game) }
					<span class="rounds">${ rounds } ${ rounds === 1 ? 'round' : 'rounds' }</span>
					<i class="fa-solid fa-chevron-down chevron" aria-hidden="true"></i>
				</button>
				${ open ? this.renderDetail(game, detailId) : nothing }
			</li>
		`;
	}

	private renderFoldedSummary(
		winner: PlayerResult | undefined,
		others: PlayerResult[],
		game: MatchHistoryGame,
	): TemplateResult {
		const tiers = getUnlockedTiers(game);

		return html`
			<span class="summary">
				${ winner && hasFinished(winner)
					? html`
						<strong>${ this.nameOf(winner.userId) }</strong> won
						${ others.length > 0
							? html`<span class="muted">vs ${ others.map(player => this.nameOf(player.userId)).join(', ') }</span>`
							: nothing }
					`
					: html`
						<strong>Nobody finished</strong>
						<span class="muted">${ game.playerResults.map(player => this.nameOf(player.userId)).join(', ') }</span>
					` }
			</span>
			${ tiers.length > 0
				? html`
					<span class="medals" title="Achievements unlocked in this game">
						<span class="medal-stack" aria-hidden="true">
							${ tiers.slice(0, maxFoldedTierIcons).map(tier => html`
								<img src=${ getAchievementTierIcon(tier) } alt="" />
							`) }
						</span>
						<span class="medal-count">
							${ tiers.length }
							<span class="visually-hidden">${ tiers.length === 1 ? 'achievement' : 'achievements' } unlocked</span>
						</span>
					</span>
				`
				: nothing }
		`;
	}

	private renderDetail(game: MatchHistoryGame, detailId: string): TemplateResult {
		return html`
			<div class="detail" id=${ detailId }>
				<aa-match-race-chart
					.game=${ game }
					.playerNames=${ game.playerResults.map(player => this.nameOf(player.userId)) }
				></aa-match-race-chart>
				${ this.renderStandings(game) }
			</div>
		`;
	}

	private renderStandings(game: MatchHistoryGame): TemplateResult {
		return html`
			<div class="standings-wrap">
				<table class="standings">
					<thead>
						<tr>
							<th scope="col"><span class="visually-hidden">Place</span>#</th>
							<th scope="col">Player</th>
							<th scope="col" class="num">Avg</th>
							<th scope="col" class="num"><abbr title="Overshoots">OS</abbr></th>
							<th scope="col" class="num">MMR</th>
							<th scope="col">Rank</th>
							<th scope="col">Unlocked</th>
						</tr>
					</thead>
					<tbody>
						${ game.playerResults.map(player => {
							const change = player.newMMR - player.oldMMR;

							return html`
								<tr>
									<td class="place">
										${ hasFinished(player)
											? player.placement
											: html`<span title="Didn't finish">–</span><span class="visually-hidden">Didn't finish</span>` }
									</td>
									<th scope="row" class="player">${ this.nameOf(player.userId) }</th>
									<td class="num">${ formatAverage(player.averageScore) }</td>
									<td class="num">${ player.overShoots }</td>
									<td class="num mmr">
										${ player.newMMR }
										<span class=${ change >= 0 ? 'gain' : 'loss' }>${ formatSigned(change) }</span>
									</td>
									<td class="rank">
										<aa-rank-display compact .rank=${ player.newRank }></aa-rank-display>
									</td>
									<td class="unlocked">${ this.renderBadges(game, player) }</td>
								</tr>
							`;
						}) }
					</tbody>
				</table>
			</div>
		`;
	}

	/** Tier badges with counts; hovering, focusing or tapping them shows the achievements. */
	private renderBadges(game: MatchHistoryGame, player: PlayerResult): TemplateResult | typeof nothing {
		const total = player.unlockedV2Achievements.length;
		if (total === 0)
			return nothing;

		const key = `${ game.gameSessionId }:${ player.userId }`;
		const open = this.unlockCard?.key === key;
		const noun = total === 1 ? 'achievement' : 'achievements';

		return html`
			<button
				type="button"
				class="badges"
				aria-label=${ `${ total } ${ noun } unlocked by ${ this.nameOf(player.userId) }` }
				aria-expanded=${ open ? 'true' : 'false' }
				aria-controls="unlock-card"
				@mouseenter=${ (event: Event) => this.showUnlockCard(event, key, player) }
				@mouseleave=${ this.hideUnlockCard }
				@focus=${ (event: Event) => this.showUnlockCard(event, key, player) }
				@blur=${ this.hideUnlockCard }
				@click=${ (event: Event) => this.showUnlockCard(event, key, player) }
				@keydown=${ this.handleBadgesKeyDown }
			>
				${ countByTier(player.unlockedV2Achievements).map(({ tier, count }) => html`
					<span class="badge">
						<img src=${ getAchievementTierIcon(tier) } alt="" />
						<span class="badge-count">${ count }</span>
					</span>
				`) }
			</button>
		`;
	}

	private renderUnlockCard(): TemplateResult | typeof nothing {
		const card = this.unlockCard;
		if (!card)
			return nothing;

		const position = card.top !== undefined
			? `top: ${ card.top }px;`
			: `bottom: ${ card.bottom ?? 0 }px;`;

		return html`
			<div
				id="unlock-card"
				class="unlock-card"
				role="tooltip"
				style=${ `left: ${ card.left }px; width: ${ unlockCardWidth }px; ${ position }` }
			>
				<p class="unlock-card-title">${ this.nameOf(card.playerId) } unlocked</p>
				<ul>
					${ card.achievements.map(achievement => {
						const tier = achievement.achievementTier as AchievementTier;

						return html`
							<li>
								<img src=${ getAchievementTierIcon(tier) } alt=${ tierName(tier) } />
								<span class="unlock-copy">
									<strong>${ achievement.renderedName }</strong>
									<span class="unlock-description">${ achievement.renderedDescription }</span>
								</span>
							</li>
						`;
					}) }
				</ul>
			</div>
		`;
	}

	static override styles = [
		sharedStyles,
		unsafeCSS(pageStyles),
	];

}

declare global {

	interface HTMLElementTagNameMap {
		'match-history-page': MatchHistoryPage;
	}
}
