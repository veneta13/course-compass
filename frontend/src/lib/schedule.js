// timetable helpers

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
export const ALL_DAYS = [...WEEKDAYS, 'Sat', 'Sun'];

const DAY_NAMES = {
    Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday',
};

// {day: 'Mon', start: '10:00', end: '12:00'} -> 'Monday 10:00–12:00'
export function formatSlotLong(slot) {
    return `${DAY_NAMES[slot.day] || slot.day} ${slot.start}–${slot.end}`;
}

export function toMinutes(time) {
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
}

export function sessionsOf(course) {
    return course.offering.schedule || [];
}

export function slotsClash(a, b) {
    return a.day === b.day && toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
}

export function courseClashesWithSlot(course, slot) {
    return sessionsOf(course).some((session) => slotsClash(session, slot));
}

export function coursesClash(a, b) {
    return sessionsOf(a).some((session) => courseClashesWithSlot(b, session));
}

export function describeCommitment(commitment) {
    return `your ${commitment.label} (${commitment.day} ${commitment.start}–${commitment.end})`;
}


export function findClashes(courses, commitments = []) {
    const clashes = [];
    courses.forEach((course, i) => {
        for (const other of courses.slice(i + 1)) {
            if (coursesClash(course, other)) {
                clashes.push({a: course.course_name, b: other.course_name, ids: [course.course_id, other.course_id]});
            }
        }
        for (const commitment of commitments) {
            if (courseClashesWithSlot(course, commitment)) {
                clashes.push({
                    a: course.course_name,
                    b: describeCommitment(commitment),
                    ids: [course.course_id, commitment.id]
                });
            }
        }
    });
    return clashes;
}

// Offerings from the backend may also carry group_options (tutorial groups to pick
// from), sessions (one-off dates, e.g. block courses) and period (first/last date).
// These helpers pick the most detailed of them that is available.

const dateFormat = (options) => (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', options);
const shortDate = dateFormat({day: 'numeric', month: 'short', year: 'numeric'});
const dayAndDate = dateFormat({weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'});

// {date: '2027-02-01', start: '09:00', end: '13:00'} -> 'Mon, 1 Feb 2027 09:00–13:00'
export function formatSession(session) {
    return `${dayAndDate(session.date)} ${session.start}${session.end ? `–${session.end}` : ''}`;
}

// {start: '2026-10-12', end: '2027-02-01'} -> '12 Oct 2026 – 1 Feb 2027'
export function formatPeriod(period) {
    if (!period) return null;
    return period.start === period.end ? shortDate(period.start) : `${shortDate(period.start)} – ${shortDate(period.end)}`;
}

// Short summary for cards and lists, e.g. 'Mon, Thu', 'Tue or Wed (pick a group)', 'Block: 1 Feb 2027 – 5 Feb 2027'.
export function offeringDaysLabel(offering) {
    const daysOf = (slots) => ALL_DAYS.filter((day) => slots.some((slot) => slot.day === day));
    if (offering.schedule?.length) return daysOf(offering.schedule).join(', ');
    const options = offering.group_options || [];
    if (options.length) {
        const days = daysOf(options.flatMap((option) => option.slots));
        return options.length > 1 ? `${days.join(' or ')} (pick a group)` : days.join(', ');
    }
    if (offering.sessions?.length) {
        const dates = offering.sessions.map((session) => session.date);
        return `Dates: ${formatPeriod({start: dates[0], end: dates[dates.length - 1]})}`;
    }
    if (offering.period) return formatPeriod(offering.period);
    return 'Not published yet';
}

export function hasAnyTimes(offering) {
    return Boolean(offering.schedule?.length || offering.group_options?.length || offering.sessions?.length || offering.period);
}
