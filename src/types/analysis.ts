export type RequirementStatus = "confirmed" | "unclear" | "missing";

export type PriorityLevel = "high" | "medium" | "low";

export type AnalysisMode = "ai" | "fallback";

export type RequirementSource = "text" | "voice" | "email" | "manual";

/** Something the client said that evidence can point into: the original request, an answer, a reply. */
export interface ProjectSource {
  /** "request" is reserved for the original request text (the project's requestText). */
  id: string;
  kind: "request" | "client_answer" | "reply" | "upload";
  /** Plain label for people, e.g. "Client answer to: When do you need it live?" */
  label: string;
  /** The exact text as received. Evidence offsets index into this string. Never edited. */
  text: string;
  createdAt: string;
  author?: string;
  /** For a client answer: the question it answers. */
  questionId?: string;
}

/** A verbatim quote inside one stored source: source.text.slice(start, end) === quote. */
export interface EvidenceRef {
  sourceId: string;
  start: number;
  end: number;
  quote: string;
}

export interface DecisionHistoryEntry {
  timestamp: string;
  source: RequirementSource;
  change: string;
}

export const REQUIREMENT_CATEGORIES = [
  "Project overview",
  "Project type",
  "Pages or screens",
  "Features and functionality",
  "Design requirements",
  "Technical constraints",
  "Deliverables",
  "Deadline and milestones",
  "Content and assets",
  "Client responsibilities",
  "Developer responsibilities",
  "Budget",
  "Acceptance criteria",
  "Other explicit constraints",
] as const;

export type RequirementCategory = (typeof REQUIREMENT_CATEGORIES)[number];

export interface RequirementItem {
  id: string;
  title: string;
  description: string;
  category: RequirementCategory;
  status: RequirementStatus;
  evidence: string | null;
  evidenceVerified: boolean;
  /** Where `evidence` sits in the original request, so repeated phrases highlight the right place. */
  evidenceStart?: number;
  evidenceEnd?: number;
  /**
   * Evidence from any stored source (the request, client answers, replies). The fields above
   * stay as the request-only shorthand for older projects and the source panel.
   */
  evidenceRefs?: EvidenceRef[];
  reason: string;
  priority: PriorityLevel;
  source?: RequirementSource;
  decisionHistory?: DecisionHistoryEntry[];
}

export interface AmbiguityItem {
  id: string;
  phrase: string;
  phraseVerified: boolean;
  issue: string;
  clarification: string;
  question: string;
  priority: PriorityLevel;
}

export interface MissingInfoItem {
  id: string;
  field: string;
  reason: string;
  question: string;
  priority: PriorityLevel;
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  priority: PriorityLevel;
  impactArea: string;
  whyItMatters: string;
  sourceType: "ambiguity" | "missing" | "unclear_requirement";
  /** Requirements this question would settle. Empty when it is about something not yet in scope. */
  relatedRequirementIds?: string[];
  /** Typical answers a client might give, offered as quick picks. Never treated as decided. */
  answerOptions?: string[];
}

/** A fact a builder needs before quoting, and whether the client actually stated it. */
export interface KeyFact {
  id: string;
  label: string;
  value: string | null;
  status: "stated" | "unclear" | "not_stated";
  evidence: string | null;
  evidenceVerified: boolean;
}

/** Something projects like this usually need that the client never mentioned. Never confirmed scope. */
export interface ImpliedNeed {
  id: string;
  title: string;
  why: string;
  question: string;
}

export interface AnalysisRisk {
  id: string;
  title: string;
  detail: string;
  severity: "high" | "medium" | "low";
  mitigation: string;
  evidence: string | null;
}

export type NextActionKind = "ask_client" | "decide" | "prepare" | "plan";

/** A concrete step the freelancer should take next, in order of importance. */
export interface NextAction {
  id: string;
  title: string;
  detail: string;
  kind: NextActionKind;
  priority: PriorityLevel;
  questionIds: string[];
}

export interface ConfirmedDeliverableItem {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  notes: string;
  evidence: string | null;
  evidenceVerified: boolean;
  source: "extracted" | "user";
}

export interface UnclearDeliverableItem {
  id: string;
  title: string;
  description: string;
  reason: string;
  evidence: string | null;
  evidenceVerified: boolean;
}

export interface BriefTextField {
  value: string;
  isConfirmed: boolean;
  source: "extracted" | "to_be_confirmed" | "user_edited";
  originalValue: string;
}

export interface BriefListItem {
  id: string;
  text: string;
  source: "extracted" | "user_edited" | "user_added";
  originalText?: string;
  evidence?: string | null;
}

export interface EditableProjectBrief {
  projectTitle: BriefTextField;
  projectOverview: BriefTextField;
  confirmedObjectives: BriefListItem[];
  confirmedDeliverables: BriefListItem[];
  confirmedFeatures: BriefListItem[];
  confirmedConstraints: BriefListItem[];
  confirmedTimeline: BriefTextField;
  confirmedResponsibilities: BriefListItem[];
  acceptanceCriteria: BriefTextField;
  openDecisions: BriefListItem[];
  scopeClarificationNotes: BriefListItem[];
}

export interface AnalysisSummaryStats {
  totalRequirements: number;
  confirmedCount: number;
  unclearCount: number;
  missingCount: number;
  ambiguitiesCount: number;
  highPriorityQuestionsCount: number;
}

export interface AnalysisResult {
  analysisMode: AnalysisMode;
  providerLabel: string;
  fallbackReason?: string;
  /** Machine-readable reason for a fallback run (e.g. "overloaded", "timeout", "not_a_request"). */
  fallbackCode?: string;
  /** The AI model that produced the result, when analysisMode is "ai". */
  model?: string;
  /** Notes about the input itself (e.g. instruction-like text was found and ignored). */
  inputWarnings?: string[];
  analyzedAt: string;
  originalRequest: string;
  projectTitle: string;
  projectSummary: string;
  summary: AnalysisSummaryStats;
  requirements: RequirementItem[];
  ambiguities: AmbiguityItem[];
  missingInformation: MissingInfoItem[];
  clarificationQuestions: ClarificationQuestion[];
  deliverables: {
    confirmed: ConfirmedDeliverableItem[];
    needsClarification: UnclearDeliverableItem[];
  };
  brief: EditableProjectBrief;
  /** Added in the richer analysis; absent on projects analyzed before it. */
  keyFacts?: KeyFact[];
  impliedNeeds?: ImpliedNeed[];
  risks?: AnalysisRisk[];
  nextActions?: NextAction[];
}

export interface AssistantPreferences {
  assistantName: string;
  preferredVoice: "Aoede" | "Charon" | "Fenrir" | "Kore" | "Puck";
  preferredLanguage: string;
  multilingualMode: boolean;
  communicationStyle: "professional" | "friendly" | "concise" | "detailed";
  technicalDepth: "beginner-friendly" | "technical";
}

export interface VoiceTurnEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  inputMode: "voice" | "text";
  extractedUpdates?: string[];
}

export type EmailTemplateType =
  | "clarification_request"
  | "follow_up_reminder"
  | "confirmed_scope"
  | "project_summary"
  | "scope_approval"
  | "meeting_request"
  | "custom";

export interface EmailDraft {
  template: EmailTemplateType;
  recipient: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  tone: "professional" | "friendly" | "concise";
}

export interface SentEmailRecord {
  id: string;
  gmailMessageId?: string;
  recipient: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  template: EmailTemplateType;
  sentAt: string;
  status: "sent" | "failed";
  error?: string;
}
