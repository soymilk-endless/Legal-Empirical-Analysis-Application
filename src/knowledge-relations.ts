import type { AnalysisMethod } from './analysis-methods'

export const conceptsForMethods: Record<AnalysisMethod, string[]> = {
  describe: ['category', 'number', 'center', 'spread', 'quartiles'],
  frequencies: ['frequency', 'category', 'ordinal', 'identifier'],
  crosstab: ['category', 'frequency', 'stratification'],
  grouped: ['center', 'stratification', 'interval', 'weight'],
  missing: ['missing', 'sample', 'unit'],
  distribution: ['distribution', 'quartiles', 'center'],
  normality: ['distribution', 'hypothesis', 'residual'],
  reliability: ['scale', 'ordinal', 'standardize'],
  oneSample: ['center', 'hypothesis', 'df', 'interval'],
  welch: ['pairing', 'spread', 'interval', 'effect', 'power'],
  paired: ['pairing', 'center', 'df', 'cluster'],
  anova: ['effect', 'stratification', 'residual', 'multiple-tests'],
  mannWhitney: ['rank', 'ordinal', 'pairing', 'effect'],
  wilcoxon: ['rank', 'pairing', 'hypothesis'],
  kruskal: ['rank', 'stratification', 'multiple-tests'],
  mcnemar: ['category', 'pairing', 'event'],
  chiSquare: ['frequency', 'category', 'hypothesis', 'effect'],
  fisher: ['frequency', 'odds', 'pairing'],
  pearson: ['correlation', 'number', 'interval'],
  spearman: ['rank', 'ordinal', 'correlation'],
  kendall: ['rank', 'ordinal', 'correlation'],
  matrix: ['sample', 'correlation', 'multiple-tests', 'collinearity'],
  partial: ['covariate', 'confounding', 'residual', 'predictors'],
  linear: ['predictors', 'covariate', 'dummy', 'coefficient', 'residual', 'fit', 'collinearity', 'cluster'],
  logistic: ['covariate', 'event', 'odds', 'marginal', 'dummy', 'coefficient', 'fit'],
}

export const conceptRelations: Record<string, string[]> = {
  covariate: ['predictors', 'confounding', 'interaction', 'mediator', 'collider', 'dummy'],
  confounding: ['stratification', 'weight', 'correlation'],
  interaction: ['stratification', 'coefficient'],
  collider: ['sample'],
  unit: ['cluster', 'identifier'],
  odds: ['marginal', 'event'],
}
