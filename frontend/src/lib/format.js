const MISSING = '—';

// Order and labels of GradeSummary.bands, matching the grade_distribution_bands view.
export const GRADE_BANDS = [
    {key: 'very_good', name: 'Very good', label: '1.0–1.5'},
    {key: 'good', name: 'Good', label: '1.6–2.5'},
    {key: 'satisfactory', name: 'Satisfactory', label: '2.6–3.5'},
    {key: 'sufficient', name: 'Sufficient', label: '3.6–4.0'},
    {key: 'failed', name: 'Failed', label: 'Failed'},
];

export function formatGrade(grade) {
    return grade == null ? MISSING : Number(grade).toFixed(1);
}

// 'good' for 1.0–1.7, 'weak' for 2.7 and worse, 'neutral' in between, 'none' if not a grade
export function gradeTone(grade) {
    const value = parseFloat(grade);
    if (Number.isNaN(value)) return 'none';
    if (value <= 1.7) return 'good';
    if (value >= 2.7) return 'weak';
    return 'neutral';
}

export function formatPercent(share) {
    return share == null ? MISSING : `${Math.round(share * 100)}%`;
}

export function formatRating(rating) {
    return rating?.average == null ? MISSING : `${rating.average.toFixed(1)} / 5`;
}

// 'WS2024' -> 'Winter 2024/25', 'SS2025' -> 'Summer 2025'; other text is shown as it is
export function formatSemester(code) {
    if (!code) return '';
    if (!/^(WS|SS)\d{4}$/.test(code)) return code;
    const year = Number(code.slice(2));
    return code.startsWith('WS') ? `Winter ${year}/${String(year + 1).slice(2)}` : `Summer ${year}`;
}

// The `count` semesters up to and including `latest` ('WS2026'), newest first:
// ['WS2026', 'SS2026', 'WS2025', ...]
export function recentSemesters(latest, count = 12) {
    let winter = latest.startsWith('WS');
    let year = Number(latest.slice(2));
    const codes = [];
    for (let i = 0; i < count; i++) {
        codes.push(`${winter ? 'WS' : 'SS'}${year}`);
        if (!winter) year -= 1;
        winter = !winter;
    }
    return codes;
}

export function formatDate(iso) {
    return new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'});
}

// 'Practical Course: Large Language Models' -> 'Large Language Models'
export function shortCourseName(name) {
    return name.replace(/^(Practical Course|Seminar):\s*/i, '').replace('Introduction to ', 'Intro to ');
}

// plural(1, 'course') -> 'course', plural(3, 'course') -> 'courses'
export function plural(count, singular, pluralForm = `${singular}s`) {
    return count === 1 ? singular : pluralForm;
}

// {firstName: 'Lena', lastName: 'Maier'} -> 'LM'
export function initialsOf(person, fallback) {
    const initials = `${person.firstName?.[0] || ''}${person.lastName?.[0] || ''}`.toUpperCase();
    return initials || fallback;
}

export const WORKLOADS = ['light', 'medium', 'heavy'];

export function isHeavy(course) {
    return course.workload === 'heavy';
}

export function workloadLabel(workload) {
    return workload ? workload[0].toUpperCase() + workload.slice(1) : MISSING;
}

// light < medium < heavy < unknown, for sorting
export function byWorkload(a, b) {
    const rank = (course) => (course.workload ? WORKLOADS.indexOf(course.workload) : WORKLOADS.length);
    return rank(a) - rank(b);
}

// Fields the real database often doesn't have yet (ECTS, workload, times).
export function ectsLabel(ects) {
    return ects == null ? null : `${ects} ECTS`;
}

export function sumOf(list, key) {
    return list.reduce((sum, item) => sum + (Number(item[key]) || 0), 0);
}
