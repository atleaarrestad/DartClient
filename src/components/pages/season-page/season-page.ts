import '../../aa-loading-state/aa-loading-state.js';
import '../../season-hit-chart/season-hit-chart.js';
import '../../../ui/dartboard/aa-dartboard.js';
import '../../../ui/button/aa-button.js';
import '../../../ui/error-state/aa-error-state.js';

import type { RouterLocation } from '@vaadin/router';
import { html, nothing, PropertyValues, unsafeCSS } from 'lit';
import { LitElement } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { container } from 'tsyringe';

import { faIcons } from '../../../faIcons.js';
import { getAbsoluteBase } from '../../../getAbsoluteBase.js';
import { getErrorMessage } from '../../../helpers/getErrorMessage.js';
import {
	formatAimSpot,
	getLeadLevel,
	getLeadsOverNext,
	getSeasonFieldLayout,
	getSeasonProgress,
	getTopAimSpots,
	leadRingFullAt,
	leadRingSegments,
	type SeasonAimSpot,
	type SeasonFieldLayout,
	type SeasonFieldPin,
	type SeasonProgress,
} from '../../../helpers/seasonSheet.js';
import {
	aggregateHitCounts,
	formatDecimal,
	formatPercent,
	getSeasonOverview,
	getSeasonRows,
	type SeasonOverviewValue,
	type SeasonRow,
} from '../../../helpers/seasonStatistics.js';
import { getRankDisplayValue, getRankIcon } from '../../../models/rank.js';
import { HitCount, Season, User } from '../../../models/schemas.js';
import { DialogService } from '../../../services/dialogService.js';
import { SeasonService } from '../../../services/seasonService.js';
import { UserService } from '../../../services/userService.js';
import { seasonSpotlightDialogTemplate } from '../../../templates/dialogTemplates.js';
import type { DartboardTone, DartboardZone } from '../../../ui/dartboard/aa-dartboard.js';
import { polar } from '../../../ui/dartboard/dartboardGeometry.js';
import {
	getSeasonSpotlightDefinition,
	getSeasonSpotlightPodiums,
	getSeasonSpotlightTop10,
	type SeasonSpotlightAction,
	type SeasonSpotlightPodiumGroup,
} from '../../season-spotlights/season-spotlight-definitions.js';
import seasonPageStyles from './season-page.css?inline';

const base = getAbsoluteBase();

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const profileHref = (row: SeasonRow): string => `${ base }user/${ row.user.id }`;

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st. */
const ordinal = (value: number): string => {
	const suffixes = { one: 'st', two: 'nd', few: 'rd', other: 'th' } as const;
	const rule = new Intl.PluralRules('en-GB', { type: 'ordinal' }).select(value) as keyof typeof suffixes;

	return `${ value }${ suffixes[rule] ?? 'th' }`;
};

/** Podium places in display order: second, first, third. */
const podiumPlaces = [ 1, 0, 2 ] as const;

/** Most-hit spot first: the board's gold, lime and cyan highlights. */
const aimTones: readonly DartboardTone[] = [ 'tertiary', 'secondary', 'primary' ];

const toBoardZones = (spots: readonly SeasonAimSpot[]): DartboardZone[] =>
	spots.map((spot, index) => ({
		number: spot.number,
		ring:   spot.ring === 'bull' ? 'segment' : spot.ring,
		tone:   aimTones[index],
	}));

/*
 * The lead ring around the podium dartboard, in a -100…100 box where the board's rim is radius 80 (the board
 * itself spans -82…82). It is an open arc with its gap at the bottom, where the lead number sits.
 */
const leadRingRadius = 92;
const leadRingSweep = 260;
const leadRingLength = leadRingRadius * leadRingSweep * Math.PI / 180;
/** The white track is drawn as one dash per segment, so thin gaps mark every 250 MMR. */
const leadRingSegmentGap = 3;
const leadRingTrackDashes =
	`${ leadRingLength / leadRingSegments - leadRingSegmentGap } ${ leadRingSegmentGap }`;
const leadRingPath = ((): string => {
	const gap = (360 - leadRingSweep) / 2 * Math.PI / 180;
	const [ startX, startY ] = polar(leadRingRadius, Math.PI + gap);
	const [ endX, endY ] = polar(leadRingRadius, Math.PI - gap);

	return `M${ startX } ${ startY } A${ leadRingRadius } ${ leadRingRadius } 0 1 1 ${ endX } ${ endY }`;
})();

/**
 * The season page as one sheet: header, stage (top three), totals, every player on an MMR line by tier,
 * spotlights next to the hit distribution, and the full standings.
 */
@customElement('season-page')
export class SeasonPage extends LitElement {

	private seasonService: SeasonService;
	private userService:   UserService;
	private dialogService: DialogService;

	@state() private season?: Season;
	@state() private users:   User[] = [];
	@state() private isLoading = true;
	@state() private loadError = '';

	/** The `/season/:id` parameter; the current season is shown when it is missing or unknown. */
	private requestedSeasonId?: string;
	private loadGeneration = 0;

	// Derived from `users` and `season` in willUpdate, once per change instead of per render call.
	/** Players with at least one match this season, highest MMR first. */
	private rows:            SeasonRow[] = [];
	/** MMR over the next player down, per row; undefined for the last. */
	private leads:           (number | undefined)[] = [];
	private overview:        SeasonOverviewValue[] = [];
	private field:           SeasonFieldLayout = { bands: [], pins: [], ticks: [] };
	private spotlightGroups: SeasonSpotlightPodiumGroup[] = [];
	private hitCounts:       HitCount[] = [];

	constructor() {
		super();
		this.userService = container.resolve(UserService);
		this.seasonService = container.resolve(SeasonService);
		this.dialogService = container.resolve(DialogService);
	}

	onBeforeEnter(location: RouterLocation): void {
		const id = location.params['id'];
		const seasonId = typeof id === 'string' && id.length > 0 ? id : undefined;
		if (this.loadGeneration > 0 && seasonId === this.requestedSeasonId)
			return;

		this.requestedSeasonId = seasonId;
		void this.load();
	}

	override connectedCallback(): void {
		super.connectedCallback();

		// The router loads in onBeforeEnter; this covers the page being used outside a route.
		if (this.loadGeneration === 0)
			void this.load();
	}

	private async load(): Promise<void> {
		const generation = ++this.loadGeneration;
		this.isLoading = true;
		this.loadError = '';

		try {
			const season = await this.resolveSeason();
			if (generation !== this.loadGeneration)
				return;

			const users = await this.userService.getAllUsers({
				forceRefresh: true,
				query:        {
					includeFinishCounts:     true,
					includeHitCounts:        true,
					includeMatchSnapshots:   true,
					includeSeasonStatistics: true,
					limitToSeasonId:         season.id,
				},
			});
			if (generation !== this.loadGeneration)
				return;

			this.season = season;
			this.users = users;
		}
		catch (error) {
			if (generation === this.loadGeneration)
				this.loadError = getErrorMessage(error, 'Unable to load season stats.');
		}
		finally {
			if (generation === this.loadGeneration)
				this.isLoading = false;
		}
	}

	private async resolveSeason(): Promise<Season> {
		if (this.requestedSeasonId) {
			const seasons = await this.seasonService.getAll();
			const requested = seasons.find(season => season.id === this.requestedSeasonId);
			if (requested)
				return requested;
		}

		const current = await this.seasonService.getCurrentSeason() as Season | undefined;
		if (!current)
			throw new Error('There is no current season.');

		return current;
	}

	override willUpdate(changedProperties: PropertyValues): void {
		super.willUpdate(changedProperties);

		if (!changedProperties.has('users') && !changedProperties.has('season'))
			return;

		this.rows = getSeasonRows(this.users, this.season?.id ?? '').filter(row => row.matchCount > 0);
		this.leads = getLeadsOverNext(this.rows);
		this.overview = getSeasonOverview(this.rows);
		this.field = getSeasonFieldLayout(this.rows, this.season?.rankThresholds ?? []);
		this.spotlightGroups = getSeasonSpotlightPodiums(this.rows);
		this.hitCounts = aggregateHitCounts(this.rows);
	}

	private async openSpotlight(action: SeasonSpotlightAction): Promise<void> {
		const definition = getSeasonSpotlightDefinition(action);
		if (!definition)
			return;

		try {
			await this.dialogService.open(
				seasonSpotlightDialogTemplate({
					title:       definition.title,
					description: definition.description,
					valueLabel:  definition.valueLabel,
					rows:        getSeasonSpotlightTop10(definition, this.rows),
				}),
				{ title: definition.title },
			);
		}
		catch {
			// Another dialog is already open; it keeps the focus.
		}
	}

	override render(): unknown {
		if (this.loadError && !this.isLoading) {
			return html`
				<section class="wrap">
					<aa-error-state
						class="load-error"
						heading="Unable to load season stats"
						message=${ this.loadError }
					>
						<i slot="icon" class="fa-solid fa-triangle-exclamation"></i>
						<aa-button
							slot="actions"
							type="button"
							variant="primary"
							@click=${ () => void this.load() }
						>
							Try again
						</aa-button>
					</aa-error-state>
				</section>
			`;
		}

		return html`
			<aa-loading-state
				?loading=${ this.isLoading }
				label="Loading season stats"
			>
				${ this.isLoading || !this.season ? null : this.renderSheet(this.season) }
			</aa-loading-state>
		`;
	}

	private renderSheet(season: Season): unknown {
		return html`
			<div class="wrap">
				<article class="sheet" aria-label=${ season.name }>
					${ this.renderHeader(season) }
					${ this.rows.length
						? html`
							${ this.renderStage() }
							${ this.renderTotals() }
							${ this.renderField() }
							<div class="split">
								${ this.renderSpotlights() }
								<aa-season-hit-chart class="split-side" .hits=${ this.hitCounts }></aa-season-hit-chart>
							</div>
							${ this.renderStandings() }
						`
						: html`<p class="empty">Nobody has played a match this season yet.</p>` }
				</article>
			</div>
		`;
	}

	private renderHeader(season: Season): unknown {
		const progress = getSeasonProgress(season.startDate, season.endDate, new Date());

		return html`
			<header class="sheet-header">
				<div class="title">
					<h1>${ season.name }</h1>
					<p>${ dateFormat.format(season.startDate) } – ${ dateFormat.format(season.endDate) }</p>
				</div>
				<div class="progress">
					<div class="progress-labels">
						<span>${ this.getWeekLabel(progress) }</span>
						<span>${ this.getTimeLabel(progress) }</span>
					</div>
					<div class="weeks" role="img" aria-label=${ this.getWeekLabel(progress) }>
						${ Array.from({ length: progress.totalWeeks }, (_, index) => {
							const week = index + 1;
							const state = week < progress.currentWeek || progress.phase === 'ended'
								? 'done'
								: week === progress.currentWeek ? 'now' : 'ahead';

							return html`<span class="week" data-state=${ state }></span>`;
						}) }
					</div>
				</div>
			</header>
		`;
	}

	private getWeekLabel(progress: SeasonProgress): string {
		if (progress.phase === 'upcoming')
			return `${ progress.totalWeeks } weeks`;

		return `Week ${ progress.currentWeek } of ${ progress.totalWeeks }`;
	}

	private getTimeLabel(progress: SeasonProgress): string {
		const days = (count: number): string => `${ count } ${ count === 1 ? 'day' : 'days' }`;

		switch (progress.phase) {
		case 'upcoming': return `Starts in ${ days(progress.daysUntilStart) }`;
		case 'running': return `${ days(progress.daysLeft) } left`;
		case 'ended': return 'Season ended';
		}
	}

	private renderStage(): unknown {
		return html`
			<section class="stage" aria-label="Podium">
				<ol class="podium">
					${ podiumPlaces.map(index => {
						const row = this.rows[index];

						return row ? this.renderPodiumPlace(row, index + 1) : html`<li class="place empty-place"></li>`;
					}) }
				</ol>
				<div class="stage-floor"></div>
			</section>
		`;
	}

	private renderPodiumPlace(row: SeasonRow, place: number): unknown {
		const spots = getTopAimSpots(row.stats.hitCounts ?? []);
		const aimLabel = spots.length
			? `${ row.alias } hits ${ spots.map(formatAimSpot).join(', ') } most`
			: `No hits recorded for ${ row.alias }`;

		return html`
			<li class="place" data-place=${ place } value=${ place }>
				<span class="beam" aria-hidden="true"></span>
				<a class="podium-player" href=${ profileHref(row) }>
					<span class="visually-hidden">${ ordinal(place) } place:</span>
					<img class="podium-icon" src=${ getRankIcon(row.rank) } alt="">
					<span class="podium-name">${ row.alias }</span>
					<span class="podium-rank">${ getRankDisplayValue(row.rank) }</span>
					<span class="aim">
						${ this.renderLeadRing(this.leads[place - 1]) }
						<aa-dartboard .zones=${ toBoardZones(spots) } label=${ aimLabel }></aa-dartboard>
						${ this.renderLeadTag(this.leads[place - 1], place) }
					</span>
				</a>
				<span class="step">
					<span class="step-place" aria-hidden="true">${ place }</span>
					<span class="step-mmr">${ row.mmr.toLocaleString() } <small>MMR</small></span>
				</span>
			</li>
		`;
	}

	/** An open ring around the board that fills with the lead: six 250-MMR segments, full at `leadRingFullAt`. */
	private renderLeadRing(lead: number | undefined): unknown {
		if (lead === undefined)
			return nothing;

		const filled = Math.min(1, Math.max(0, lead) / leadRingFullAt) * leadRingLength;

		return html`
			<svg class="lead-ring" data-level=${ getLeadLevel(lead) } viewBox="-100 -100 200 200" aria-hidden="true">
				<path class="lead-ring-edge" d=${ leadRingPath }></path>
				<path class="lead-ring-track" d=${ leadRingPath } stroke-dasharray=${ leadRingTrackDashes }></path>
				<path
					class="lead-ring-fill"
					d=${ leadRingPath }
					stroke-dasharray=${ `${ filled } ${ leadRingLength + 10 }` }
					visibility=${ filled > 0 ? 'visible' : 'hidden' }
				></path>
			</svg>
		`;
	}

	private renderLeadTag(lead: number | undefined, place: number): unknown {
		if (lead === undefined)
			return nothing;

		return html`
			<span class="lead-tag" title=${ `${ lead } MMR ahead of ${ ordinal(place + 1) }` }>
				+${ lead.toLocaleString() }<span class="visually-hidden"> MMR ahead of ${ ordinal(place + 1) }</span>
			</span>
		`;
	}

	private renderTotals(): unknown {
		return html`
			<dl class="totals">
				${ this.overview.map(stat => html`
					<div>
						<dt>${ stat.label }</dt>
						<dd>${ stat.value.toLocaleString() }</dd>
					</div>
				`) }
			</dl>
		`;
	}

	/** Every player pinned by MMR on bands for the season's rank tiers. */
	private renderField(): unknown {
		return html`
			<section class="band field-scroll" aria-label="Every player by MMR and rank tier">
				<div class="field">
					<div class="field-bands">
						${ this.field.bands.map(band => html`
							<span style=${ `width: ${ band.widthPercent }%; background: ${ band.color }` }>${ band.label }</span>
						`) }
					</div>
					${ this.field.pins.map(pin => html`
						<a
							class="pin"
							data-lane=${ pin.lane }
							data-place=${ pin.position <= 3 ? pin.position : nothing }
							style=${ `left: ${ pin.leftPercent }%` }
							href=${ profileHref(pin.row) }
							title=${ this.getPinTitle(pin) }
						>
							<img src=${ getRankIcon(pin.row.rank) } alt="">
							<span>${ pin.row.alias }</span>
						</a>
					`) }
					<div class="field-ticks" aria-hidden="true">
						${ this.field.ticks.map(tick => html`
							<span style=${ `left: ${ tick.leftPercent }%` }>${ tick.value.toLocaleString() }</span>
						`) }
					</div>
				</div>
			</section>
		`;
	}

	private getPinTitle(pin: SeasonFieldPin): string {
		return `${ ordinal(pin.position) } · ${ pin.row.alias } · ${ getRankDisplayValue(pin.row.rank) } · ${ pin.row.mmr } MMR`;
	}

	private renderSpotlights(): unknown {
		return html`
			<section class="split-main" aria-labelledby="season-spotlights-title">
				<header class="band-head">
					<h2 id="season-spotlights-title">Spotlights</h2>
					<span>Pick one for its top 10</span>
				</header>
				<div class="table-scroll">
					<table class="medals">
						<thead>
							<tr>
								<th scope="col">Award</th>
								<th scope="col" data-place="1">1st</th>
								<th scope="col" data-place="2">2nd</th>
								<th scope="col" data-place="3">3rd</th>
							</tr>
						</thead>
						${ this.spotlightGroups.map(group => html`
							<tbody>
								<tr class="group-row"><th colspan="4" scope="colgroup">${ group.label }</th></tr>
								${ group.podiums.map(podium => html`
									<tr class="medal-row" @click=${ () => void this.openSpotlight(podium.action) }>
										<th scope="row">
											<button type="button" class="award" title=${ podium.subtext }>
												<i class=${ podium.iconClass } aria-hidden="true"></i>
												<span>
													<span class="award-title">${ podium.title }</span>
													${ podium.qualification
														? html`
															<span class="award-note" title=${ podium.qualification.explanation }>
																${ podium.qualification.label }
															</span>
														`
														: nothing }
												</span>
											</button>
										</th>
										${ [ 0, 1, 2 ].map(index => {
											const entry = podium.entries[index];

											return html`
												<td>
													${ entry
														? html`
															<span class="medal-entry">
																<span class="medal-name">${ entry.alias }</span>
																<span class="medal-value">${ entry.value }</span>
															</span>
														`
														: html`<span class="medal-none">—</span>` }
												</td>
											`;
										}) }
									</tr>
								`) }
							</tbody>
						`) }
					</table>
				</div>
			</section>
		`;
	}

	/** Everyone in MMR order; the top three keep their medal colours, the rest show how far off 3rd they are. */
	private renderStandings(): unknown {
		const podiumMmr = this.rows[Math.min(2, this.rows.length - 1)]!.mmr;

		return html`
			<section class="band" aria-label="Standings">
				<div class="table-scroll">
					<table class="standings">
						<thead>
							<tr>
								<th scope="col">#</th>
								<th scope="col">Player</th>
								<th scope="col" class="num">MMR</th>
								<th scope="col" class="num">To podium</th>
								<th scope="col" class="num">Rim%</th>
								<th scope="col" class="num">Avg finish rnd</th>
							</tr>
						</thead>
						<tbody>
							${ this.rows.map((row, index) => {
								const place = index + 1;
								const onPodium = place <= 3;

								return html`
									<tr data-place=${ onPodium ? place : nothing }>
										<td class="position"><span>${ place }</span></td>
										<td>
											<a class="player" href=${ profileHref(row) }>
												<img src=${ getRankIcon(row.rank) } alt="">
												<strong>${ row.alias }</strong>
												<span>${ getRankDisplayValue(row.rank) }</span>
											</a>
										</td>
										<td class="num mmr">${ row.mmr.toLocaleString() }</td>
										<td class="num">
											${ onPodium
												? html`<span class="medal-none">—</span>`
												: html`<span class="gap">${ (podiumMmr - row.mmr).toLocaleString() } MMR</span>` }
										</td>
										<td class="num">${ formatPercent(row.rimPercent) }</td>
										<td class="num">${ formatDecimal(row.averageFinishRound) }</td>
									</tr>
								`;
							}) }
						</tbody>
					</table>
				</div>
			</section>
		`;
	}

	static override styles = [ faIcons, unsafeCSS(seasonPageStyles) ];

}
