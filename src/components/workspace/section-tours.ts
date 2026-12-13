import type { SpotStep } from "./SectionTour";

export type SectionTourKey =
  | "request"
  | "review-overview"
  | "review-requirements"
  | "questions"
  | "brief-brief"
  | "brief-checklist"
  | "brief-proposal"
  | "share"
  | "agent"
  | "projects";

export const SECTION_TOUR_NAMES: Record<SectionTourKey, string> = {
  request: "Request",
  "review-overview": "Review: Overview",
  "review-requirements": "Review: Requirements",
  questions: "Questions",
  "brief-brief": "Brief: Project brief",
  "brief-checklist": "Brief: Build checklist",
  "brief-proposal": "Brief: Proposal",
  share: "Share",
  agent: "AI agent",
  projects: "Projects",
};

const NAV: SpotStep[] = [
  {
    target: "aside button",
    text: "AI agent",
    title: "Your AI agent",
    body: "Always at the top. It emails the client, reads their answers and updates the brief. The line under it says what it's doing.",
  },
  {
    target: 'aside nav[aria-label="Stages"]',
    title: "Your five stages",
    body: "Work moves from Request to Share. Each stage shows a count of what needs you, and a tick when it's done.",
  },
  {
    target: 'aside [aria-label="Next step"], aside section',
    text: "Next step",
    title: "Next step",
    body: "Not sure what to do? This card always names the most useful next action and takes you there.",
  },
];

/** Steps for each section. Controls that aren't on the page at the time are skipped. */
export const SECTION_TOURS: Record<SectionTourKey, SpotStep[]> = {
  request: [
    {
      target: "#project-request-input",
      title: "Paste the client's request",
      body: "Drop in their email, chat or meeting notes exactly as written. Every requirement found later quotes these words.",
    },
    {
      target: "main button",
      text: "Upload",
      title: "Or upload a file",
      body: "Add a text, Word or PDF file instead of pasting.",
    },
    {
      target: "main button",
      text: "Bakery website",
      title: "No request yet? Try a sample",
      body: "Load an example request to see how everything works before using a real one.",
    },
    {
      target: "main button",
      text: "Analyze request",
      title: "Analyze",
      body: "Finds the requirements, what's unclear or missing, and the questions to ask. Takes a few seconds.",
    },
    ...NAV,
  ],
  "review-overview": [
    {
      target: '#review-tab-overview, [id="review-tab-overview"]',
      title: "Two views",
      body: "Overview gives the summary. Requirements lists every item so you can check and edit it.",
    },
    {
      target: "#summary-title",
      title: "What the client wants",
      body: "A short summary of the project, written from their request.",
    },
    {
      target: "main button",
      text: "Clear enough to build",
      title: "Confirmed, unclear, missing",
      body: "Confirmed items are clear. Unclear ones were mentioned but not defined. Missing ones are decisions nobody raised. Click one to see the list.",
    },
    {
      target: "#next-title",
      title: "What to do next",
      body: "A short to-do list. Record a decision here and it's saved straight into the brief.",
    },
    {
      target: "#facts-title",
      title: "What you need to quote",
      body: "The facts a price depends on, and which ones you still don't have.",
    },
    {
      target: "#risks-title",
      title: "Watch out for",
      body: "Risks in the request, like vague wording or work that tends to grow.",
    },
  ],
  "review-requirements": [
    {
      target: "main button",
      text: "All",
      title: "Filter the list",
      body: "Show everything, or only the unclear, missing or confirmed items.",
    },
    {
      target: "main summary, main section",
      text: "client's message",
      title: "Check against their words",
      body: "Open the original message to see where each requirement came from.",
    },
    {
      target: 'main [data-tour="requirement"]',
      title: "Each requirement",
      body: "Tap one to open it: what was asked, why it's unclear, and the exact quote it came from. Use the pencil to edit it or the bin to remove it.",
    },
    {
      target: "main button",
      text: "Mark confirmed",
      title: "Confirm it",
      body: "Once you're sure what the client means, mark it confirmed. Only confirmed work goes into the quote.",
    },
    {
      target: "main button",
      text: "Add requirement",
      title: "Add what's missing",
      body: "Add something the analysis missed. It starts as unclear until you confirm it.",
    },
  ],
  questions: [
    {
      target: "#qtab-open",
      title: "To ask, answered, set aside",
      body: "Questions move between these lists as you answer them or decide they don't matter.",
    },
    {
      target: '[id^="question-"]',
      title: "One question at a time",
      body: "The ones that block the quote come first. Each shows why it matters and which requirements it affects.",
    },
    {
      target: "main button",
      text: "Save and next",
      title: "Answer what you know",
      body: "Pick a suggested answer or type your own. Ask later keeps it on the list; Not relevant sets it aside.",
    },
    {
      target: "main button",
      text: "Draft an email",
      title: "Send the rest to the client",
      body: "Copy the open questions or turn them into a ready-to-send email.",
    },
    {
      target: "#pending-updates",
      title: "Answers update the brief",
      body: "When an answer changes a requirement, it shows here. Add it to the brief or leave it for now.",
    },
    {
      target: "main button",
      text: "One at a time",
      title: "Change the layout",
      body: "Switch between one question at a time and a full list.",
    },
  ],
  "brief-brief": [
    {
      target: "#brief-tab-brief",
      title: "Brief, checklist, proposal",
      body: "The brief to share, a task list for building it, and the priced quote.",
    },
    {
      target: '#brief-panel button[aria-label^="1."]',
      title: "Sections at a glance",
      body: "Each section says whether it came from the request, still needs confirming, or was edited by you. Click one to jump to it.",
    },
    {
      target: "#brief-projectOverview",
      title: "Edit any section",
      body: "Type straight into the brief. Your edits are kept even if the analysis runs again.",
    },
    {
      target: "#brief-panel button",
      text: "Preview",
      title: "Preview",
      body: "See the brief the way the client will read it.",
    },
    {
      target: "#brief-panel button",
      text: "Download .md",
      title: "Copy or download",
      body: "Copy the brief or download it. More formats are in Share.",
    },
  ],
  "brief-checklist": [
    {
      target: "#brief-panel button",
      text: "Generate tasks",
      title: "Make tasks from the requirements",
      body: "Turns the confirmed requirements into a build checklist you can track.",
    },
    {
      target: '#brief-panel select[aria-label="New task priority"]',
      title: "Add your own tasks",
      body: "Give a task a priority and add it to the list.",
    },
    {
      target: '#brief-panel select[aria-label="Filter tasks by status"]',
      title: "Filter and track",
      body: "Filter by status or priority, and update each task as work moves along. Drag tasks to reorder them.",
    },
  ],
  "brief-proposal": [
    {
      target: "#brief-panel",
      text: "Quote total",
      title: "Your quote at a glance",
      body: "The total, how long the work takes, whether it fits the deadline and the client's budget.",
    },
    {
      target: "#proposal-step-1",
      title: "Step 1: your rate and terms",
      body: "Set your hourly rate, currency, hours a week and how the client pays. Save them once for every new proposal.",
    },
    {
      target: "#proposal-step-2",
      title: "Step 2: check the estimate",
      body: "Each piece of work has an hour estimate. Use − and + to adjust it, or ask AI to double-check.",
    },
    {
      target: "#proposal-step-3",
      title: "Step 3: approve and send",
      body: "A short checklist shows what's left. Approve to save a version you can print, save as PDF or send.",
    },
  ],
  share: [
    {
      target: "main h2",
      text: "Client review link",
      title: "One link for the client",
      body: "Create a link where the client answers questions and approves the brief. They don't need an account.",
    },
    {
      target: "main button",
      text: "Copy link",
      title: "Copy and send",
      body: "Send the link however you like. Update the client's page after you change the brief; their answers are kept.",
    },
    {
      target: "#client-review",
      title: "Follow the review",
      body: "Answers, approvals and change requests appear here on their own. Check now looks straight away.",
    },
    {
      target: "main h2",
      text: "Export the brief",
      title: "Export",
      body: "Download the brief or full specification as Word, PDF, Markdown or plain text.",
    },
    {
      target: "main h2",
      text: "User stories",
      title: "For your developers",
      body: "Turn the requirements into user stories and test cases.",
    },
  ],
  agent: [
    {
      target: "#agent-panel-title",
      title: "Your agent",
      body: "It emails the client your open questions, reads their answers, updates the brief and asks again until they sign off.",
    },
    {
      target: "main fieldset",
      text: "How much the agent does",
      title: "How much it does on its own",
      body: "Observe only drafts. Approve each step waits for you. Routine steps sends reminders itself, and Full loop also sends follow-up questions.",
    },
    {
      target: 'main [role="switch"]',
      title: "Full autonomy",
      body: "Turn this on and the agent sends every email and applies the client's answers without waiting for you. It still keeps to your limits.",
    },
    {
      target: "main button",
      text: "Run agent",
      title: "Start it",
      body: "Starts work on this project. Pause or stop it at any time.",
    },
    {
      target: "main h3",
      text: "Waiting for you",
      title: "Approvals",
      body: "Emails and brief updates wait here. Edit them, approve or reject.",
    },
    {
      target: "#agent-settings-title",
      title: "Make it yours",
      body: "Choose who it emails, how emails sound, your sign-off, and its limits.",
    },
  ],
  projects: [
    {
      target: 'main input[type="search"], main input',
      title: "Find a project",
      body: "Search by name or client.",
    },
    {
      target: "main button",
      text: "Waiting for client",
      title: "Filter by status",
      body: "See drafts, projects waiting on the client, and ones they approved or want changed.",
    },
    {
      target: "main select",
      title: "Sort",
      body: "Order by last opened, last edited, newest or name.",
    },
    {
      target: 'main button[aria-label^="Rename"]',
      title: "Rename, duplicate or delete",
      body: "Duplicate a project to reuse it as a starting point for a similar client.",
    },
    {
      target: "main button",
      text: "New project",
      title: "Start a new one",
      body: "Opens a blank request.",
    },
  ],
};
