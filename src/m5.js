/**
 * M5 read-only Rovo action handlers.
 *
 * The exported production handler uses the real Forge KVS repository from
 * `platform/runtime.js`. The factory is exported so Node tests can exercise
 * the same action logic against an isolated repository without loading demo
 * fixtures or changing deployed data.
 */

import {
  EVIDENCE_CATEGORIES,
  GAP_SEVERITIES,
  GAP_STATUSES,
  NOTICES,
} from '../contracts/constants.js';
import { maskContractEvidence } from './platform/liveBridge.js';
import { requireReadOnlyAction } from './platform/permissions.js';

function validateListGapsInput(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid input: expected an object.');
  }

  if (typeof payload.releaseId !== 'string' || payload.releaseId.trim().length === 0) {
    throw new Error('Invalid input: releaseId must be a non-empty string.');
  }

  for (const [name, values] of [
    ['severity', GAP_SEVERITIES],
    ['status', GAP_STATUSES],
  ]) {
    if (payload[name] !== undefined && !values.includes(payload[name])) {
      throw new Error(`Invalid input: ${name} must be one of ${values.join(', ')}.`);
    }
  }

  return {
    releaseId: payload.releaseId.trim(),
    severity: payload.severity,
    status: payload.status,
  };
}

/**
 * Return only the factual fields approved by the shared Gap entity contract
 * and needed to explain and cite the recorded finding. In particular, this
 * excludes acknowledgement reasons and resolution notes, which can contain
 * counsel-authored text and are not needed by this action.
 */
function toPublicGap(gap) {
  return {
    id: gap.id,
    releaseId: gap.releaseId,
    ruleId: gap.ruleId,
    severity: gap.severity,
    title: gap.title,
    evidenceIds: Array.isArray(gap.evidenceIds) ? [...gap.evidenceIds] : [],
    relatedIssueKey: gap.relatedIssueKey ?? null,
    relatedIssueUrl: gap.relatedIssueUrl ?? null,
    status: gap.status,
    rationale: gap.rationale,
    detectedAt: gap.detectedAt,
  };
}

/**
 * Read all pages for one release. A repeated cursor or malformed page is an
 * incomplete repository read, so the summary action reports it as unavailable
 * instead of returning counts that look complete.
 */
async function listAllReleaseEvidence(repository, releaseId) {
  const items = [];
  const seenCursors = new Set();
  let cursor = null;

  do {
    const page = await repository.listEvidence({ releaseId, cursor, limit: 100 });
    if (!page || !Array.isArray(page.items)) {
      throw new Error('Evidence repository returned an invalid page.');
    }

    items.push(...page.items);
    if (page.nextCursor !== null && page.nextCursor !== undefined) {
      if (typeof page.nextCursor !== 'string' || page.nextCursor.length === 0 || seenCursors.has(page.nextCursor)) {
        throw new Error('Evidence repository returned an invalid pagination cursor.');
      }
      seenCursors.add(page.nextCursor);
      cursor = page.nextCursor;
    } else {
      cursor = null;
    }
  } while (cursor !== null);

  return items;
}

/**
 * Keep citations useful while enforcing the stricter M3 public-evidence
 * projection: any non-`none` classification has no URL or source ID here.
 */
function toPublicEvidenceReference(item) {
  const masked = maskContractEvidence(item);
  const isUnprotected = item.classification === 'none';

  return {
    evidenceId: masked.id,
    category: masked.category,
    classificationLabel: masked.classificationLabel,
    ...(isUnprotected
      ? {
        source: masked.source,
        sourceId: masked.sourceId,
        url: masked.url,
      }
      : { protected: true }),
  };
}

function getCoverage(evaluation) {
  if (evaluation?.complete === true) return 'complete';
  if (evaluation?.complete === false) return 'incomplete';
  return 'unknown';
}

/**
 * Make one safe disclosure-index row. Only unclassified evidence may expose
 * its source ID, original title, or link. All source titles are explicitly
 * marked as untrusted content for the Rovo agent.
 */
function toDisclosureIndexEntry(item) {
  const masked = maskContractEvidence(item);
  const isUnprotected = item.classification === 'none';
  const hasPermittedUrl = isUnprotected && typeof masked.url === 'string' && masked.url.length > 0;

  return {
    evidenceId: masked.id,
    category: masked.category,
    source: masked.source,
    classificationLabel: masked.classificationLabel,
    capturedAt: masked.capturedAt,
    untrustedTitle: masked.title,
    ...(isUnprotected ? { sourceId: masked.sourceId } : { protected: true }),
    citation: {
      status: !isUnprotected ? 'withheld_protected' : hasPermittedUrl ? 'available' : 'missing',
      ...(hasPermittedUrl ? { url: masked.url } : {}),
    },
  };
}

/**
 * Creates M5 handlers with repository dependencies supplied by the caller.
 * Production calls use the repository and authorization guard exported by
 * `platform/runtime.js`; tests supply a repository backed by an in-memory
 * driver to avoid touching real site data.
 */
export function createM5Actions({ repository, readOnlyGuard = requireReadOnlyAction } = {}) {
  if (!repository) throw new Error('An M5 repository dependency is required.');
  return {
    /**
     * Lists stored gap findings for one real release without changing them.
     * Forge Rovo invokes action functions with `(payload, context)`.
     */
    async listGaps(payload, context) {
      // Authorize before reading any release or gap data.
      readOnlyGuard(context, 'listGaps');
      const input = validateListGapsInput(payload);

      try {
        const release = await repository.getRelease(input.releaseId);
        if (!release) {
          return {
            status: 'unavailable',
            reason: 'release_not_found',
            releaseId: input.releaseId,
            gaps: [],
            count: 0,
            coverage: 'unknown',
            message: 'No stored release record was found for this release ID.',
            disclaimer: NOTICES.READINESS_DISCLAIMER,
          };
        }

        const [storedGaps, evaluation] = await Promise.all([
          repository.listGapsByRelease(input.releaseId),
          repository.getGapEvaluation(input.releaseId),
        ]);

        if (!Array.isArray(storedGaps)) {
          return {
            status: 'unavailable',
            reason: 'gap_data_unavailable',
            releaseId: input.releaseId,
            gaps: [],
            count: 0,
            coverage: 'unknown',
            message: 'The repository did not return a valid gap result.',
            disclaimer: NOTICES.READINESS_DISCLAIMER,
          };
        }

        const filteredGaps = storedGaps.filter((gap) =>
          (!input.severity || gap.severity === input.severity)
          && (!input.status || gap.status === input.status)
        );
        const coverage = evaluation?.complete === true
          ? 'complete'
          : evaluation?.complete === false
            ? 'incomplete'
            : 'unknown';

        return {
          status: filteredGaps.length === 0 ? 'empty' : 'ok',
          releaseId: input.releaseId,
          gaps: filteredGaps.map(toPublicGap),
          count: filteredGaps.length,
          coverage,
          message: filteredGaps.length === 0
            ? 'No recorded gaps matched this request.'
            : undefined,
          disclaimer: NOTICES.READINESS_DISCLAIMER,
        };
      } catch {
        // Keep storage errors distinct from an empty successful query. Do not
        // return internal exception details to the Rovo response.
        return {
          status: 'unavailable',
          reason: 'repository_error',
          releaseId: input.releaseId,
          gaps: [],
          count: 0,
          coverage: 'unknown',
          message: 'Gap data could not be read from the repository.',
          disclaimer: NOTICES.READINESS_DISCLAIMER,
        };
      }
    },

    /** Summarizes stored release evidence, findings, and direct-scope holds. */
    async getReleaseSummary(payload, context) {
      // Authorize before reading any release, evidence, gap, or hold data.
      readOnlyGuard(context, 'getReleaseSummary');
      const input = validateListGapsInput({ releaseId: payload?.releaseId });

      try {
        const release = await repository.getRelease(input.releaseId);
        if (!release) {
          return {
            status: 'unavailable',
            reason: 'release_not_found',
            releaseId: input.releaseId,
            disclaimer: NOTICES.READINESS_DISCLAIMER,
            message: 'No stored release record was found for this release ID.',
          };
        }

        const [evidence, gaps, holds, evaluation] = await Promise.all([
          listAllReleaseEvidence(repository, input.releaseId),
          repository.listGapsByRelease(input.releaseId),
          repository.listHolds(input.releaseId),
          repository.getGapEvaluation(input.releaseId),
        ]);

        if (!Array.isArray(gaps) || !Array.isArray(holds)) {
          return {
            status: 'unavailable',
            reason: 'summary_data_unavailable',
            releaseId: input.releaseId,
            disclaimer: NOTICES.READINESS_DISCLAIMER,
            message: 'One or more release summary records could not be read.',
          };
        }

        const evidenceByCategory = Object.fromEntries(EVIDENCE_CATEGORIES.map((category) => [category, 0]));
        for (const item of evidence) {
          evidenceByCategory[item.category] = (evidenceByCategory[item.category] || 0) + 1;
        }

        const openGaps = gaps.filter((gap) => gap.status === 'open');
        const openGapsBySeverity = Object.fromEntries(GAP_SEVERITIES.map((severity) => [severity, 0]));
        for (const gap of openGaps) {
          if (Object.hasOwn(openGapsBySeverity, gap.severity)) openGapsBySeverity[gap.severity] += 1;
        }

        const activeReleaseScopedHolds = holds.filter((hold) => hold.status === 'active');
        const coverage = getCoverage(evaluation);

        return {
          status: evidence.length === 0 && gaps.length === 0 && activeReleaseScopedHolds.length === 0
            ? 'empty'
            : 'ok',
          release: {
            releaseId: release.id,
            name: release.name,
            version: release.version,
            status: release.status,
          },
          evidence: {
            total: evidence.length,
            byCategory: evidenceByCategory,
            protectedCount: evidence.filter((item) => item.classification !== 'none').length,
            references: evidence.map(toPublicEvidenceReference),
          },
          gaps: {
            recordedTotal: gaps.length,
            recordedOpenTotal: openGaps.length,
            recordedOpenBySeverity: openGapsBySeverity,
          },
          holds: {
            activeReleaseScopedCount: activeReleaseScopedHolds.length,
            coverage: 'direct_release_scope_only',
            limitation: 'JQL- and label-scoped holds are not matched to this release by the repository query.',
          },
          evaluation: {
            coverage,
            evaluatedAt: evaluation?.evaluatedAt ?? null,
            message: coverage === 'incomplete'
              ? 'The recorded evaluation reports incomplete source coverage.'
              : coverage === 'unknown'
                ? 'No complete evaluation record is available; counts reflect only records currently stored.'
                : undefined,
          },
          disclaimer: NOTICES.READINESS_DISCLAIMER,
        };
      } catch {
        // Do not turn a failed page read into a plausible but incomplete count.
        return {
          status: 'unavailable',
          reason: 'repository_error',
          releaseId: input.releaseId,
          disclaimer: NOTICES.READINESS_DISCLAIMER,
          message: 'Release summary data could not be fully read from the repository.',
        };
      }
    },

    /** Builds a read-only index from stored evidence; it never creates a bundle. */
    async draftDisclosureIndex(payload, context) {
      // Authorize before reading release or evidence records.
      readOnlyGuard(context, 'draftDisclosureIndex');
      const input = validateListGapsInput({ releaseId: payload?.releaseId });

      try {
        const release = await repository.getRelease(input.releaseId);
        if (!release) {
          return {
            status: 'unavailable',
            reason: 'release_not_found',
            releaseId: input.releaseId,
            disclaimer: NOTICES.READINESS_DISCLAIMER,
            message: 'No stored release record was found for this release ID.',
          };
        }

        const [evidence, evaluation] = await Promise.all([
          listAllReleaseEvidence(repository, input.releaseId),
          repository.getGapEvaluation(input.releaseId),
        ]);

        const grouped = new Map(EVIDENCE_CATEGORIES.map((category) => [category, []]));
        const citationCounts = { available: 0, missing: 0, withheld_protected: 0 };
        for (const item of evidence) {
          if (!grouped.has(item.category)) grouped.set(item.category, []);
          const entry = toDisclosureIndexEntry(item);
          grouped.get(item.category).push(entry);
          citationCounts[entry.citation.status] += 1;
        }

        const groups = [...grouped.entries()].map(([category, entries]) => ({
          category,
          count: entries.length,
          items: entries,
        }));
        const coverage = getCoverage(evaluation);

        return {
          status: coverage === 'incomplete'
            ? 'incomplete'
            : evidence.length === 0
              ? 'empty'
              : 'ok',
          release: {
            releaseId: release.id,
            name: release.name,
            version: release.version,
          },
          totalItems: evidence.length,
          groups,
          citations: citationCounts,
          coverage,
          sourceTextHandling: NOTICES.UNTRUSTED_INPUT_RULE,
          message: coverage === 'incomplete'
            ? 'The stored evidence index is based on a release evaluation with incomplete source coverage.'
            : coverage === 'unknown'
              ? 'Evaluation coverage is unknown; this index contains only evidence records currently stored.'
              : evidence.length === 0
                ? 'No evidence records are currently stored for this release.'
                : undefined,
          disclaimer: NOTICES.READINESS_DISCLAIMER,
        };
      } catch {
        return {
          status: 'unavailable',
          reason: 'repository_error',
          releaseId: input.releaseId,
          disclaimer: NOTICES.READINESS_DISCLAIMER,
          message: 'The disclosure index could not be fully read from the repository.',
        };
      }
    },
  };
}

/** Production Forge entry point, wired to the shared runtime exports. */
export async function listGaps(payload, context) {
  const { repo: repository, requireReadOnlyAction: readOnlyGuard } = await import('./platform/runtime.js');
  return createM5Actions({ repository, readOnlyGuard }).listGaps(payload, context);
}

/** Production Forge entry point, wired to the shared runtime exports. */
export async function getReleaseSummary(payload, context) {
  const { repo: repository, requireReadOnlyAction: readOnlyGuard } = await import('./platform/runtime.js');
  return createM5Actions({ repository, readOnlyGuard }).getReleaseSummary(payload, context);
}

/** Production Forge entry point, wired to the shared runtime exports. */
export async function draftDisclosureIndex(payload, context) {
  const { repo: repository, requireReadOnlyAction: readOnlyGuard } = await import('./platform/runtime.js');
  return createM5Actions({ repository, readOnlyGuard }).draftDisclosureIndex(payload, context);
}
