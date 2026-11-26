import '../../ui/segmented-control/aa-segmented-control.js';
import '../aa-dartboard-heatmap/aa-dartboard-heatmap.js';
import '../aa-heatmap-chart/aa-heatmap-chart.js';

import { html, LitElement, nothing, TemplateResult, unsafeCSS } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

import type { HitCount } from '../../models/schemas.js';
import type { SegmentedControlChangeEvent } from '../../ui/segmented-control/aa-segmented-control.js';
import seasonHitChartStyles from './season-hit-chart.css?inline';

type SeasonHitView = 'board' | 'graph';

const seasonHitViews = [
	{ value: 'board', label: 'Board' },
	{ value: 'graph', label: 'Graph' },
];

/**
 * The season's hit distribution as one band of the season sheet: a heading row with a Board | Graph switch
 * and a chart that fills the rest of the band's height.
 */
@customElement('aa-season-hit-chart')
export class SeasonHitChart extends LitElement {

	@property({ attribute: false }) hits: HitCount[] = [];
	@state() private selectedView:        SeasonHitView = 'board';

	override render(): TemplateResult | typeof nothing {
		return html`
			<section class="hits" aria-labelledby="season-hits-title">
				<header class="band-head">
					<h2 id="season-hits-title">Where the darts land</h2>
					${ this.hits.length
						? html`
							<aa-segmented-control
								label="Hit distribution view"
								.items=${ seasonHitViews }
								.selected=${ this.selectedView }
								@segmented-control-change=${ (event: SegmentedControlChangeEvent) => {
									this.selectedView = event.detail as SeasonHitView;
								} }
							></aa-segmented-control>
						`
						: nothing }
				</header>

				<div class="chart" data-view=${ this.selectedView }>
					${ !this.hits.length
						? html`<p class="empty">No hits recorded yet.</p>`
						: this.selectedView === 'board'
							? html`<aa-dartboard-heatmap .hits=${ this.hits }></aa-dartboard-heatmap>`
							: html`<aa-hit-count-chart .hits=${ this.hits }></aa-hit-count-chart>` }
				</div>
			</section>
		`;
	}

	static override styles = unsafeCSS(seasonHitChartStyles);

}

declare global {
	interface HTMLElementTagNameMap {
		'aa-season-hit-chart': SeasonHitChart;
	}
}
