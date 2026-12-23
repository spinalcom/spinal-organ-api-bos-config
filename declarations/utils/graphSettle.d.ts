/**
 * Waits until the hub answered the changes of links made so far (a converted hub confirms them later; on a hub that was
 * not converted there is nothing to wait for). A change the hub refused was taken back: an error, so that the request
 * that made it does not answer success.
 */
export declare function confirmGraphChanges(what: string): Promise<void>;
