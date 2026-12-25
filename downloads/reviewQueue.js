// Decides which pending deletion is offered next. It has no Shell dependencies.
// A review keeps its id only while its items are the same, so whatever the user
// decided about one never applies to another.
export const MAX_NAMES = 5;

export class ReviewQueue {
    constructor() {
        this._reviews = [];
        this._settled = new Set();
    }

    update(reviews) {
        this._reviews = reviews;
        const listed = new Set(reviews.map(({id}) => id));
        this._settled = new Set([...this._settled].filter(id => listed.has(id)));
    }

    // Answered, or left for later.
    settle(id) {
        this._settled.add(id);
    }

    // DriveSync did not accept the answer: ask again while the review exists.
    restore(id) {
        this._settled.delete(id);
    }

    get current() {
        return this._reviews.find(({id}) => !this._settled.has(id)) ?? null;
    }
}

// Files go to the trash from here only when all of them can be seen here.
export function isAnswerable({count, items}) {
    return count > 0 && count <= MAX_NAMES && items.length === count;
}
