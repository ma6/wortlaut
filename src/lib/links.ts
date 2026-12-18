// Addresses outside the app (#44), kept in one place.

/** The project on GitHub. */
export const REPO_URL = "https://github.com/ma6/wortlaut";

/** The author's website. */
export const WEBSITE_URL = "https://martin-gude.com";

/** Notes of the newest release (#56). */
export const RELEASES_URL = `${REPO_URL}/releases/latest`;

/** Notion's list of integrations: create one, copy its token, give it access (#75). */
export const NOTION_INTEGRATIONS_URL = "https://www.notion.so/profile/integrations";

/** API tokens of an Atlassian account, for Confluence Cloud (#76). */
export const ATLASSIAN_API_TOKENS_URL = "https://id.atlassian.com/manage-profile/security/api-tokens";

/** Personal access tokens on a Confluence Data Center site (#77). */
export const confluenceTokensUrl = (site: string) => `${site.replace(/\/+$/, "")}/plugins/personalaccesstokens/usertokens.action`;
