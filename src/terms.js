export const roles = {
  Leads: "Lead",
  Prospects: "Prospect",
  Clients: "Client",
  Network: "Network",
  Investors: "Investor",
};
export const terms = {
  Contact:
    "A person in this workspace. One contact can have several relationships.",
  Company: "An organization linked to one or more contacts.",
  Relationship: "The role a contact has in your work.",
  Lead: "A potential client being evaluated.",
  Prospect: "A qualified lead assigned to at least one Partner.",
  Client: "A customer. Ownership carries over from the Prospect.",
  Network: "An external contact who may introduce leads or receive referrals.",
  Investor: "A contact considering or making an investment in a Client.",
  Partner:
    "A person responsible for follow-up. Select partners from Essentials → Partners. No login is required.",
  Partners: "Assign one or more Partners. The first is the primary owner.",
  Stage:
    "The current step within a relationship. Configure stages under Settings → Tree Configuration.",
  Communication:
    "Emails linked to this contact, with direction, date and delivery status.",
  History:
    "A system-generated record of changes, interactions and workflow activity.",
  "Referred through": "The active Network contact who introduced this lead.",
  "Referred to":
    "The active Network contact who received this lead. This stops automated follow-up.",
  "Leads received": "Contacts introduced by this Network contact.",
  "Leads referred": "Contacts sent to this Network contact.",
  "Investment in":
    "The Client receiving the investment. Required for commitment.",
  "Needs review":
    "Contact details await approval. Automated outreach is locked.",
  Reviewed: "Contact details were approved. Approval alone starts no email.",
  Workflow: "A sequence of actions or rules configured in Communication.",
  "Workflow group":
    "A, B or C identifies an existing follow-up sequence independently of the stage.",
  Trigger: "An event or time limit that can move a contact or suggest a move.",
  Autopilot:
    "Manual waits for you. Assisted suggests a move. Automatic moves when allowed.",
  Campaign: "A separate outreach board with its own stages.",
  Task: "A shared action assigned to contacts. Use Manage tasks on a contact card to create one.",
  Expertise: "A Partner’s specialty, selected from workspace settings.",
  Industry: "A business sector defined in workspace settings.",
  ListCleaner: "Review and transfer imported records into Contacts.",
  "Lost & Found": "Contacts set aside for investigation.",
  "Deleted contacts": "Removed from active lists. Restoring keeps the history.",
};
export const stageText = {
  "Leads/long_term": "Keep in touch over a longer period.",
  "Leads/warm": "Interest is developing.",
  "Leads/hot": "Ready for a qualification decision.",
  "Leads/dormant": "Follow-up is on hold.",
  "Leads/referred": "Sent to a Network contact. Automation is stopped.",
  "Prospects/qualified": "A Partner has taken ownership.",
  "Prospects/introduction": "The initial introduction is complete.",
  "Prospects/meeting": "A meeting has been arranged.",
  "Prospects/needs_identified": "The requirements are understood.",
  "Prospects/deal_ready": "The proposal can be prepared.",
  "Prospects/proposal_sent": "The prospect has received the proposal.",
  "Clients/active": "The client engagement is ongoing.",
  "Clients/on_pause": "Client stage automation is suspended.",
  "Network/identified": "A possible referral source has been identified.",
  "Network/contacted": "Initial outreach has begun.",
  "Network/exploring": "Both sides are exploring collaboration.",
  "Network/negotiating": "Collaboration terms are under discussion.",
  "Network/active": "Available for referrals in either direction.",
  "Investors/identified": "A potential investor has been identified.",
  "Investors/approached": "An investment discussion has been initiated.",
  "Investors/interested": "The investor has expressed interest.",
  "Investors/due_diligence": "The investor is evaluating the Client.",
  "Investors/committed": "The investor has committed to a linked Client.",
};
