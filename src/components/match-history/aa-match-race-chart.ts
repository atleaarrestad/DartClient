import { html, LitElement, svg, type TemplateResult, unsafeCSS } from 'lit';
import { customElement, property } from 'lit/decorators.js';

import { buildRaceChart, getPlayerLineStyle } from '../../helpers/matchHistory.js';
import type { MatchHistoryGame } from '../../models/schemas.js';
import raceChartStyles from './aa-match-race-chart.css?inline';

/**
 * Running score per round of a finished game, one line per player. Players are told apart
 * by colour and dash, keyed in the legend below; red dots mark overshoot rounds.
 */
@customElement('aa-match-race-chart')
export class AaMatchRaceChart extends LitElement {

	@property({ attribute: false }) game?:       MatchHistoryGame;
	/** In placement order: the legend and the chart's accessible label. */
	@property({ attribute: false }) playerNames: string[] = [];

	override render(): TemplateResult | null {
		if (!this.game)
			return null;

		const chart = buildRaceChart(this.game);
		const { frame } = chart;
		const right = frame.width - frame.right;
		const midY = (chart.goalY + chart.baseY) / 2;
		const label = `Running score per round for ${ this.playerNames.join(', ') }, `
			+ `${ chart.roundCount } rounds, goal ${ chart.goal }`;

		return html`
			<figure>
				<svg viewBox="0 0 ${ frame.width } ${ frame.height }" role="img" aria-label=${ label }>
					<line class="goal" x1=${ frame.left } y1=${ chart.goalY } x2=${ right } y2=${ chart.goalY }></line>
					<text class="axis strong" x=${ frame.left - 6 } y=${ chart.goalY + 4 }>${ chart.goal }</text>
					<line class="grid" x1=${ frame.left } y1=${ midY } x2=${ right } y2=${ midY }></line>
					<text class="axis" x=${ frame.left - 6 } y=${ midY + 4 }>${ Math.round(chart.goal / 2) }</text>
					<line class="base" x1=${ frame.left } y1=${ chart.baseY } x2=${ right } y2=${ chart.baseY }></line>
					<text class="axis" x=${ frame.left - 6 } y=${ chart.baseY + 4 }>0</text>
					${ chart.ticks.map(tick => svg`
						<text class="tick" x=${ tick.x } y=${ frame.height - 8 }>${ tick.label }</text>
					`) }
					${ chart.lines.map(line => svg`
						<polyline
							class="line"
							points=${ line.points }
							stroke=${ line.style.color }
							stroke-dasharray=${ line.style.dash || 'none' }
						></polyline>
						${ line.overshoots.map(point => svg`
							<circle class="overshoot" cx=${ point.x } cy=${ point.y } r="6"></circle>
						`) }
					`) }
				</svg>
				<figcaption>
					<ul class="legend">
						${ this.playerNames.map((name, index) => {
							const style = getPlayerLineStyle(index);

							return html`
								<li>
									<svg class="legend-line" viewBox="0 0 28 8" aria-hidden="true">
										<line
											x1="2" y1="4" x2="26" y2="4"
											stroke=${ style.color }
											stroke-dasharray=${ style.dash || 'none' }
										></line>
									</svg>
									${ name }
								</li>
							`;
						}) }
						<li class="overshoot-item">
							<span class="overshoot-key" aria-hidden="true"></span>
							Overshoot
						</li>
					</ul>
				</figcaption>
			</figure>
		`;
	}

	static override styles = unsafeCSS(raceChartStyles);

}

declare global {

	interface HTMLElementTagNameMap {
		'aa-match-race-chart': AaMatchRaceChart;
	}
}
