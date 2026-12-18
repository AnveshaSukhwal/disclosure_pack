import { cap } from "./capture";
import { jf } from "./collectors/jira";
import { cf } from "./collectors/confluence";
import { db } from "./repo"; // M1's repository, or the temporary adapter below

const who = (e: any): string =>
    e.atlassianId ?? e.associatedUsers?.[0]?.accountId ?? "unknown";

export const onJira = async (e: any) => {
    console.log("JIRA", e.eventType, JSON.stringify(e).slice(0, 1500));
    const r = await cap(db, jf, "jira", String(e.issue.id), who(e), new Date().toISOString());
    console.log("capture", e.eventType, e.issue.key, r);
};

export const onConf = async (e: any) => {
    console.log("CONF", e.eventType, JSON.stringify(e).slice(0, 1500));
    const r = await cap(db, cf, "confluence", String(e.content.id), who(e), new Date().toISOString());
    console.log("capture", e.eventType, e.content.id, r);
};