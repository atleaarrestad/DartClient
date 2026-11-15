import { z } from 'zod';

import { ThrowType } from './enums.js';
import type { PlayerRounds } from './schemas.js';

export const AchievementEvaluationPhaseSchema = z.enum([
	'Live',
	'GameCompleted',
	'Progression',
]);

export const AchievementVersionStatusSchema = z.enum([ 'Draft', 'Published' ]);

export const AchievementParameterKindSchema = z.enum([
	'IntegerRange',
	'IntegerSet',
	'StringSet',
	'BooleanSet',
]);

export const AchievementParameterDefinitionSchema = z.object({
	name: z.string(),
	kind: AchievementParameterKindSchema,
	minimum: z.number().int().nullable().optional(),
	maximum: z.number().int().nullable().optional(),
	step: z.number().int(),
	integerValues: z.array(z.number().int()),
	stringValues: z.array(z.string()),
	booleanValues: z.array(z.boolean()),
});

export const AchievementCategoryResponseSchema = z.object({
	id: z.string().uuid(),
	seasonId: z.string().uuid(),
	name: z.string(),
	sortOrder: z.number().int().nonnegative(),
	isArchived: z.boolean(),
	usageCount: z.number().int().nonnegative(),
});

export const AchievementTemplateVersionResponseSchema = z.object({
	id: z.string().uuid(),
	versionNumber: z.number().int().positive(),
	status: AchievementVersionStatusSchema,
	evaluationPhase: AchievementEvaluationPhaseSchema,
	nameTemplate: z.string(),
	descriptionTemplate: z.string(),
	categoryId: z.string().uuid(),
	categoryName: z.string(),
	categoryIsArchived: z.boolean(),
	achievementTier: z.number().int(),
	parameters: z.array(AchievementParameterDefinitionSchema),
	definition: z.record(z.string(), z.unknown()),
	createdAtUtc: z.string(),
	publishedAtUtc: z.string().nullable().optional(),
});

export const AchievementTemplateResponseSchema = z.object({
	id: z.string().uuid(),
	seasonId: z.string().uuid(),
	createdAtUtc: z.string(),
	isBuiltIn: z.boolean().optional(),
	/** A disabled template is not evaluated and its unlocks don't count; unlocks are kept. */
	isDisabled: z.boolean().optional(),
	disabledAtUtc: z.string().nullable().optional(),
	versions: z.array(AchievementTemplateVersionResponseSchema),
});

export const AchievementInstanceResponseSchema = z.object({
	id: z.string().uuid(),
	templateId: z.string().uuid(),
	templateVersionId: z.string().uuid(),
	versionNumber: z.number().int().positive(),
	seasonId: z.string().uuid(),
	binding: z.record(z.string(), z.union([ z.string(), z.number(), z.boolean(), z.null() ])),
	bindingHash: z.string(),
	renderedName: z.string(),
	renderedDescription: z.string(),
	categoryId: z.string().uuid(),
	categoryName: z.string(),
	categoryIsArchived: z.boolean(),
	achievementTier: z.number().int(),
	evaluationPhase: AchievementEvaluationPhaseSchema,
});

export const AchievementValidationResponseSchema = z.object({
	isValid: z.boolean(),
	errors: z.array(z.string()),
	dependencies: z.array(z.string()),
	nodeCount: z.number().int().nonnegative(),
	maximumDepth: z.number().int().nonnegative(),
	generatedInstanceCount: z.number().int().nonnegative(),
});

const AchievementCatalogEntrySchema = z.object({
	kind: z.string(),
	returns: z.string(),
	inputs: z.array(z.string()),
	phases: z.array(z.string()),
});

export const AchievementBuilderCatalogSchema = z.object({
	astVersion: z.number().int().positive(),
	limits: z.object({
		maximumDefinitionTextLength: z.number().int().positive(),
		maximumAstDepth: z.number().int().positive(),
		maximumAstNodes: z.number().int().positive(),
		maximumQuantifierDepth: z.number().int().positive(),
		maximumGeneratedInstances: z.number().int().positive(),
		maximumRenderedTextLength: z.number().int().positive(),
		maximumPredictionThrows: z.number().int().positive(),
		maximumPredictionSearchCombinations: z.number().int().positive(),
		maximumPredictionSequencesPerAchievement: z.number().int().positive(),
		maximumPredictionRounds: z.number().int().positive().optional(),
	}),
	evaluationPhases: z.array(z.string()),
	parameterKinds: z.array(z.string()),
	achievementTiers: z.array(z.string()),
	versionMetadataFields: z.array(z.string()),
	roundStatuses: z.array(z.string()),
	throwTypes: z.array(z.string()),
	blocks: z.array(AchievementCatalogEntrySchema),
	fields: z.array(z.object({
		path: z.string(),
		type: z.string(),
		scopes: z.array(z.string()),
		phases: z.array(z.string()),
	})),
	progressionReducers: z.array(z.object({
		kind: z.string(),
		inputs: z.array(z.string()),
	})),
});

export const AchievementLegalHitSchema = z.object({
	hitLocation: z.number().int(),
	throwType: z.nativeEnum(ThrowType),
});

// Unknown means the search gave up before finding a sequence; never show it as unlockable.
export const AchievementPredictionOutcomeSchema = z.enum([
	'Reachable',
	'ReachableTruncated',
	'Unknown',
]);

export const AchievementPredictionSchema = z.object({
	achievement: AchievementInstanceResponseSchema,
	hitSequences: z.array(z.array(AchievementLegalHitSchema)),
	isTruncated: z.boolean(),
	outcome: AchievementPredictionOutcomeSchema,
});

// One achievement the last dart can unlock: only what the hint strip shows, since hints are
// fetched for every last dart, often over a slow connection.
export const LastDartHintSchema = z.object({
	id: z.string().uuid(),
	name: z.string(),
	tier: z.number().int(),
	// The winning hits in dart notation (S20, D16, T19, 25, Bull, Rim, Miss), easiest first.
	hits: z.array(z.string()),
});

// Darts to aim for in turn from the dart up now, to win or land on 69 this round.
export const DartRouteHintSchema = z.object({
	// The darts in dart notation, if each lands where it is aimed; the last one reaches the goal.
	hits:           z.array(z.string()),
	// The best chance of reaching the goal with the darts left.
	isSafest:       z.boolean(),
	// The best chance of reaching it in as few darts as it can be done in.
	isQuickest:     z.boolean(),
	// A rough chance (0 to 1) of reaching the goal this way, misses and re-aiming included.
	chance:         z.number(),
	// Missing the first dart still leaves a way to the goal this round.
	missLeavesAWay: z.boolean(),
});

// What the dart up now can aim for. Achievements (hints) only on the last dart, ranked best
// first and capped by the server; totalCount includes the hints beyond the cap. Older servers
// only answer for the last dart and leave the newer fields out.
export const LastDartHintsSchema = z.object({
	roundIndex: z.number().int().nonnegative(),
	// The dart the hints are for: 0 and 1 the first two darts, 2 the last.
	throwIndex: z.number().int().min(0).max(2).default(2),
	totalCount: z.number().int().nonnegative(),
	hints: z.array(LastDartHintSchema),
	// The darts that win the game, in dart notation; usually none.
	victoryHits: z.array(z.string()).default([]),
	// The darts that leave the total on 69 when the season plays the 69 rule; usually none. On
	// dart 1 the next two darts then score double, on dart 2 the last, on the last the next round.
	sixtyNineHits: z.array(z.string()).default([]),
	// The darts that bust: over an exact goal, or a failed win condition.
	bustHits: z.array(z.string()).default([]),
	// On the first two darts, the safest way to win this round, and the quickest when it is
	// another. Safest first.
	winRoutes: z.array(DartRouteHintSchema).default([]),
	// On the first two darts, the safest way to land on 69 this round, and the quickest when it
	// is another. Safest first.
	sixtyNineRoutes: z.array(DartRouteHintSchema).default([]),
});

export const PredictAchievementThrowsResponseSchema = z.object({
	validHits: z.array(AchievementLegalHitSchema),
	roundIndex: z.number().int().nonnegative(),
	startingThrowIndex: z.number().int().min(0).max(2),
	throwsRemaining: z.number().int().positive(),
	predictions: z.array(AchievementPredictionSchema),
});

export type AchievementParameterDefinition = z.infer<
	typeof AchievementParameterDefinitionSchema
>;
export type AchievementCategoryResponse = z.infer<
	typeof AchievementCategoryResponseSchema
>;
export type AchievementTemplateResponse = z.infer<typeof AchievementTemplateResponseSchema>;
export type AchievementTemplateVersionResponse = z.infer<
	typeof AchievementTemplateVersionResponseSchema
>;
export type AchievementInstanceResponse = z.infer<typeof AchievementInstanceResponseSchema>;
export type AchievementValidationResponse = z.infer<
	typeof AchievementValidationResponseSchema
>;
export type AchievementBuilderCatalog = z.infer<typeof AchievementBuilderCatalogSchema>;
export type PredictAchievementThrowsResponse = z.infer<
	typeof PredictAchievementThrowsResponseSchema
>;
export type AchievementEvaluationPhase = z.infer<typeof AchievementEvaluationPhaseSchema>;
export type AchievementLegalHit = z.infer<typeof AchievementLegalHitSchema>;
export type LastDartHint = z.infer<typeof LastDartHintSchema>;
export type LastDartHints = z.infer<typeof LastDartHintsSchema>;
export type DartRouteHint = z.infer<typeof DartRouteHintSchema>;

export interface UpsertAchievementTemplateRequest {
	seasonId: string;
	nameTemplate: string;
	descriptionTemplate: string;
	categoryId: string;
	achievementTier: number;
	evaluationPhase: AchievementEvaluationPhase;
	parameters: AchievementParameterDefinition[];
	definition: Record<string, unknown>;
}

export interface CreateAchievementCategoryRequest {
	seasonId: string;
	name: string;
}

export interface UpdateAchievementCategoryRequest {
	name: string;
}

export interface ReorderAchievementCategoriesRequest {
	seasonId: string;
	orderedCategoryIds: string[];
}

export interface PredictAchievementThrowsRequest {
	seasonId: string;
	player: PlayerRounds;
	roundIndex?: number;
	throwIndex?: number;
	throwsRemaining?: number;
	unlockedAchievementInstanceIds: string[];
}
