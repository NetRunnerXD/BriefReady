import {
  AnalysisResult,
  AssistantPreferences,
  ClarificationQuestion,
  ConfirmedDeliverableItem,
  EditableProjectBrief,
  PriorityLevel,
  ProjectSource,
  RequirementItem,
  SentEmailRecord,
  VoiceTurnEntry,
} from "./analysis";
import type { ProposalState } from "./proposal";

export type ProjectStatus =
  | "draft"
  | "awaiting_review"
  | "approved"
  | "changes_requested";

export type SaveState = "saved" | "saving" | "unsaved" | "failed";

export type MoSCoWPriority =
  | "must_have"
  | "should_have"
  | "could_have"
  | "wont_have";

export type RequirementClassification =
  | "Functional Requirements"
  | "Non-Functional Requirements"
  | "Business Requirements"
  | "User Requirements"
  | "Technical Constraints"
  | "Design Requirements"
  | "Security Requirements";

export type EpistemicLabel =
  | "explicitly_stated"
  | "ai_interpretation"
  | "suggested_requirement"
  | "unconfirmed_assumption";

export interface EnhancedRequirementMeta {
  requirementId: string;
  classification: RequirementClassification;
  moscow: MoSCoWPriority;
  moscowConfirmedByUser: boolean;
  epistemicLabel: EpistemicLabel;
  notes: string;
  rewrittenSuggestion?: string;
  rewrittenApproved?: boolean;
  originalStatement?: string;
}

export interface ContradictionItem {
  id: string;
  statementA: string;
  statementB: string;
  relatedRequirementIds: string[];
  explanation: string;
  potentialImpact: string;
  suggestedQuestion: string;
  resolutionStatus: "open" | "resolved" | "dismissed";
  resolutionNote?: string;
}

export interface DuplicateGroup {
  id: string;
  requirementIds: string[];
  similarityReason: string;
  status: "pending" | "merged" | "kept_separate" | "dismissed";
}

export interface AssumptionItem {
  id: string;
  statement: string;
  classification: EpistemicLabel;
  relatedRequirementId?: string;
  rationale: string;
  confirmed: boolean;
}

export interface DependencyEdge {
  id: string;
  fromRequirementId: string;
  toRequirementId: string;
  relationship: string;
}

export type RiskSeverity = "critical" | "high" | "medium" | "low";

export interface RiskItem {
  id: string;
  title: string;
  category:
    | "missing_requirements"
    | "conflicting_decisions"
    | "unclear_technical_constraints"
    | "unspecified_integrations"
    | "unclear_timelines"
    | "unconfirmed_budget";
  severity: RiskSeverity;
  explanation: string;
  affectedRequirementIds: string[];
  recommendedClarification: string;
  status: "open" | "mitigated" | "accepted";
}

export interface CompletenessBreakdown {
  overallPercentage: number;
  confirmedCount: number;
  unclearCount: number;
  missingCount: number;
  unresolvedQuestionsCount: number;
  openContradictionsCount: number;
  withAcceptanceCriteriaCount: number;
  methodologyNote: string;
  factors: Array<{
    label: string;
    score: number;
    maxScore: number;
    detail: string;
  }>;
}

export type QuestionResolutionStatus =
  | "open"
  | "answered"
  | "deferred"
  | "not_applicable";

export interface ProposedRequirementUpdate {
  id: string;
  questionId: string;
  targetRequirementId?: string;
  targetTitle: string;
  proposedDescription: string;
  proposedStatus: "confirmed" | "unclear";
  rationale: string;
  status: "pending" | "approved" | "rejected";
}

export interface QuestionStateRecord {
  questionId: string;
  status: QuestionResolutionStatus;
  answer: string;
  selectedOption?: string;
  options?: string[];
  relatedRequirementId?: string;
  answeredAt?: string;
  followUpQuestion?: string;
  proposedUpdate?: ProposedRequirementUpdate;
  /** Set when the answer came in through the client review link. */
  answeredBy?: "client";
  /** A client answer that differs from the one already recorded, waiting for the user to pick. */
  clientAnswer?: string;
}

export type ChecklistTaskStatus =
  | "todo"
  | "in_progress"
  | "completed"
  | "blocked";

export interface AdvancedChecklistTask {
  id: string;
  title: string;
  description: string;
  relatedRequirementId?: string;
  priority: PriorityLevel;
  status: ChecklistTaskStatus;
  category: string;
  dueDate?: string;
  notes: string;
  completed: boolean;
  source: "ai_generated" | "extracted" | "manual";
  evidence?: string | null;
  evidenceVerified?: boolean;
  order: number;
}

export interface UserStoryItem {
  id: string;
  relatedRequirementId: string;
  role: string;
  functionality: string;
  benefit: string;
  formattedStory: string;
  acceptanceCriteria: string[];
  /** "template" = built by the offline generator, not by AI. */
  source: "ai_generated" | "template" | "manual";
  verified: boolean;
}

export interface TestCaseItem {
  id: string;
  relatedRequirementId: string;
  scenario: string;
  preconditions: string[];
  steps: string[];
  expectedResult: string;
  priority: PriorityLevel;
  source: "ai_generated" | "template" | "manual";
  verified: boolean;
}

export interface ChangeHistoryEntry {
  id: string;
  timestamp: string;
  entityType:
    | "requirement"
    | "question"
    | "checklist"
    | "brief"
    | "decision"
    | "project"
    | "approval";
  entityId: string;
  entityLabel: string;
  action: "added" | "modified" | "removed" | "answered" | "approved" | "status_changed";
  previousValue?: string;
  updatedValue?: string;
  source: "user" | "ai_assistant" | "clarification_sync" | "client_review" | "system" | "agent";
  actor: string;
}

export interface ProjectVersionSnapshot {
  id: string;
  versionNumber: number;
  label: string;
  createdAt: string;
  createdBy: string;
  requirements: RequirementItem[];
  clarificationQuestions: ClarificationQuestion[];
  brief: EditableProjectBrief | null;
  checklistCount: number;
  resolvedQuestionsCount: number;
  openContradictionsCount: number;
}

export interface ClientReviewComment {
  id: string;
  targetType: "requirement" | "question" | "general";
  targetId?: string;
  author: string;
  role: "client" | "owner" | "reviewer";
  comment: string;
  createdAt: string;
}

export interface ClientRequirementDecision {
  decision: "approved" | "changes_requested";
  /** What the client wants changed. */
  note?: string;
  /** The user has dealt with this change request. */
  handled?: boolean;
  receivedAt: string;
}

/** What the workspace knows about the client's responses on the review link. */
export interface ClientReviewState {
  syncedAt: string;
  clientUpdatedAt?: string;
  reviewerName?: string;
  decisions: Record<string, ClientRequirementDecision>;
  /** The user has seen and dealt with the client's overall "Request changes". */
  overallChangesHandled?: boolean;
}

export interface WorkspaceProject {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
  requestText: string;
  /**
   * Client text received after the request (answers on the review link, replies). The original
   * request is the implicit source "request". Evidence points into these by id and offsets.
   */
  sources?: ProjectSource[];
  analysis: AnalysisResult | null;
  editableBrief: EditableProjectBrief | null;
  confirmedDeliverables: ConfirmedDeliverableItem[];
  requirementMeta: Record<string, EnhancedRequirementMeta>;
  contradictions: ContradictionItem[];
  duplicateGroups: DuplicateGroup[];
  assumptions: AssumptionItem[];
  dependencies: DependencyEdge[];
  risks: RiskItem[];
  questionStates: Record<string, QuestionStateRecord>;
  checklistTasks: AdvancedChecklistTask[];
  userStories: UserStoryItem[];
  testCases: TestCaseItem[];
  voiceHistory: VoiceTurnEntry[];
  /** Next-step ids from the analysis the user has marked done. */
  doneActionIds?: string[];
  /** Implied needs the user already added to scope or turned into a question. */
  handledNeedIds?: string[];
  assistantPreferences?: AssistantPreferences;
  sentEmails: SentEmailRecord[];
  changeHistory: ChangeHistoryEntry[];
  versions: ProjectVersionSnapshot[];
  clientComments: ClientReviewComment[];
  shareToken?: string;
  /** Secret returned when the link was created; proves this browser/account may update or revoke it. */
  shareOwnerKey?: string;
  clientReview?: ClientReviewState;
  /** Priced proposals and change orders built from the confirmed brief. */
  proposal?: ProposalState;
}
