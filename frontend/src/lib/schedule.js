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

export function formatSchedule(schedule) {
    if (!schedule?.length) return 'Times not published yet';
    return schedule.map((slot) => `${slot.day} ${slot.start}–${slot.end}`).join(' · ');
}
