// Plain words for what happened in an audit entry, used by the history lists.
export function describe(a) {
  return ({
    created: "added", "metadata-changed": "changed details of", "checked-out": "checked out", "checked-in": "saved a new version of",
    "check-out-undone": "undid check-out of", "check-out-forced-undo": "released check-out of", "state-changed": "moved", signed: "signed",
    commented: "commented on", "permissions-changed": "changed access to", deleted: "deleted", restored: "restored", destroyed: "permanently deleted",
    "share-link-created": "shared a link to", "share-link-revoked": "turned off a link to", acknowledged: "acknowledged", assigned: "assigned",
    "assignment-done": "completed a task on", "rolled-back": "restored an older version of", "files-added": "added files to", archived: "archived",
    "retention-review": "flagged for retention review", "duplicate-detected": "added a duplicate of", "workflow-set": "set the workflow of",
    "legal-hold-on": "put a legal hold on", "template-on": "made a template from", "template-off": "stopped using as a template", "legal-hold-off": "lifted the legal hold on",
    released: "released", revised: "started a new revision of", "approver-added": "added an approver to", "file-removed": "removed a file from",
    "file-related": "tied a file to an ECO on", "eco-linked": "linked an ECO to", "eco-unlinked": "unlinked an ECO from",
  })[a.action] || a.action.replace(/-/g, " ");
}
