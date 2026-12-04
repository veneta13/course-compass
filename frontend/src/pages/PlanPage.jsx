import {useState} from 'react';
import {AlertTriangle, CalendarDays, Plus, Trash2, X} from 'lucide-react';
import {api} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {useAppState} from '../state/AppState';
import {Link} from '../lib/router';
import {ALL_DAYS, findClashes, formatSchedule, sessionsOf, toMinutes, WEEKDAYS} from '../lib/schedule';
import {CURRENT_SEMESTER} from '../config';
import {ectsLabel, hoursLabel, plural, sumOf} from '../lib/format';
import {ErrorBox, Field, Loading, Tag} from '../components/ui';

const FIRST_HOUR = 8;
const LAST_HOUR = 20;
const HOUR_HEIGHT_PX = 44;
const TIMETABLE_HEIGHT_PX = (LAST_HOUR - FIRST_HOUR) * HOUR_HEIGHT_PX;

// Pixel offset of a time from the top of the timetable, clamped to the visible hours.
function timeToPx(time) {
    const minutes = Math.min(Math.max(toMinutes(time), FIRST_HOUR * 60), LAST_HOUR * 60);
    return ((minutes - FIRST_HOUR * 60) / 60) * HOUR_HEIGHT_PX;
}

// Everything shown in the timetable: course sessions and commitments, in one shape.
function toBlocks(courses, commitments) {
    const courseBlocks = courses.flatMap((course) => sessionsOf(course).map((session) => ({
        key: `${course.course_id}-${session.day}-${session.start}`,
        id: course.course_id,
        kind: 'course',
        title: course.course_name,
        link: `/courses/${course.course_id}`,
        ...session,
    })));
    const commitmentBlocks = commitments.map(({id, label, day, start, end}) => ({
        key: id,
        id,
        kind: 'commitment',
        title: label,
        day,
        start,
        end,
    }));
    return [...courseBlocks, ...commitmentBlocks];
}

const BLOCK_COLORS = {
    clash: {solid: 'bg-amber-700', light: 'bg-amber-50 border-amber-200'},
    commitment: {solid: 'bg-slate-500', light: 'bg-slate-100 border-slate-200'},
    course: {solid: 'bg-blue-700', light: 'bg-blue-50 border-blue-100'},
};

// A block links to its course page; commitments have no page.
function BlockLink({block, ...props}) {
    return block.link ? <Link to={block.link} {...props}/> : <div {...props}/>;
}

function Timetable({blocks, clashingIds}) {
    const colorsOf = (block) => BLOCK_COLORS[clashingIds.has(block.id) ? 'clash' : block.kind];
    const blocksOn = (day) => blocks.filter((b) => b.day === day);
    const days = blocks.some((b) => !WEEKDAYS.includes(b.day)) ? ALL_DAYS : WEEKDAYS;
    const hours = Array.from({length: LAST_HOUR - FIRST_HOUR + 1}, (_, i) => FIRST_HOUR + i);

    return (
        <>
            <div className="hidden md:grid text-xs"
                 style={{gridTemplateColumns: `3rem repeat(${days.length}, minmax(0, 1fr))`}}>
                <div/>
                {days.map((day) => (
                    <div key={day} className="text-center font-semibold text-slate-500 pb-2">
                        {day}
                    </div>
                ))}
                <div className="relative" style={{height: TIMETABLE_HEIGHT_PX}}>
                    {hours.map((hour, i) => (
                        <span key={hour} className="absolute right-2 -translate-y-1/2 text-3xs text-slate-400"
                              style={{top: i * HOUR_HEIGHT_PX}}>
                            {hour}:00
                        </span>
                    ))}
                </div>
                {days.map((day) => (
                    <div key={day} className="relative border-l border-slate-100" style={{height: TIMETABLE_HEIGHT_PX}}>
                        {hours.slice(0, -1).map((hour, i) => (
                            <div key={hour} className="absolute inset-x-0 border-t border-slate-100"
                                 style={{top: i * HOUR_HEIGHT_PX}}/>
                        ))}
                        {blocksOn(day).map((block) => {
                            const top = timeToPx(block.start);
                            const height = Math.max(18, timeToPx(block.end) - top);
                            return (
                                <BlockLink
                                    key={block.key}
                                    block={block}
                                    className={`absolute inset-x-1 rounded-lg px-2 py-1 overflow-hidden border-2 border-white ${colorsOf(block).solid} text-white${block.link ? ' hover:opacity-90' : ''}`}
                                    style={{top, height}}
                                    title={`${block.title} · ${block.start}–${block.end}`}
                                >
                                    <div
                                        className="font-semibold text-2xs leading-tight line-clamp-2">{block.title}</div>
                                    <div className="text-3xs opacity-80">
                                        {block.start}–{block.end}
                                    </div>
                                </BlockLink>
                            );
                        })}
                    </div>
                ))}
            </div>

            {/* Mobile: a list per day */}
            <div className="md:hidden space-y-4">
                {ALL_DAYS.map((day) => {
                    const dayBlocks = blocksOn(day).sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
                    if (!dayBlocks.length) return null;
                    return (
                        <div key={day}>
                            <div className="text-xs font-semibold text-slate-500 mb-1.5">{day}</div>
                            <ul className="space-y-1.5">
                                {dayBlocks.map((block) => (
                                    <li key={block.key}>
                                        <BlockLink
                                            block={block}
                                            className={`flex gap-3 items-center rounded-lg px-3 py-2 text-xs border ${colorsOf(block).light}`}
                                        >
                                            <span className="font-mono font-semibold text-slate-700 shrink-0">
                                                {block.start}–{block.end}
                                            </span>
                                            <span className="font-semibold text-slate-900 truncate">{block.title}</span>
                                        </BlockLink>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    );
                })}
            </div>
        </>
    );
}

const EMPTY_COMMITMENT = {label: '', day: 'Mon', start: '09:00', end: '13:00'};

function CommitmentForm({onDone}) {
    const {addCommitment} = useAppState();
    const [commitment, setCommitment] = useState(EMPTY_COMMITMENT);
    const update = (patch) => setCommitment({...commitment, ...patch});
    const endsAfterStart = toMinutes(commitment.end) > toMinutes(commitment.start);
    const valid = commitment.label.trim() && endsAfterStart;

    const submit = (e) => {
        e.preventDefault();
        if (!valid) return;
        addCommitment({...commitment, label: commitment.label.trim()});
        onDone();
    };

    return (
        <form onSubmit={submit} className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <Field label="What is it?">
                <input
                    autoFocus
                    value={commitment.label}
                    onChange={(e) => update({label: e.target.value})}
                    placeholder="e.g. Part-time job"
                    className="input"
                />
            </Field>
            <div className="grid grid-cols-3 gap-2">
                <Field label="Day">
                    <select value={commitment.day} onChange={(e) => update({day: e.target.value})} className="input">
                        {ALL_DAYS.map((day) => <option key={day}>{day}</option>)}
                    </select>
                </Field>
                <Field label="From">
                    <input type="time" step="900" value={commitment.start}
                           onChange={(e) => update({start: e.target.value})} className="input"/>
                </Field>
                <Field label="To">
                    <input type="time" step="900" value={commitment.end} onChange={(e) => update({end: e.target.value})}
                           className="input"/>
                </Field>
            </div>
            {commitment.label && !endsAfterStart &&
                <p className="error-text">The end time must be after the start time.</p>}
            <div className="flex justify-end gap-2">
                <button
                    type="button"
                    onClick={onDone}
                    className="btn-sm btn-ghost"
                >
                    Cancel
                </button>
                <button
                    type="submit"
                    disabled={!valid}
                    className="btn-sm btn-primary"
                >
                    Save
                </button>
            </div>
        </form>
    );
}

function CommitmentsCard() {
    const {profile, removeCommitment} = useAppState();
    const [adding, setAdding] = useState(false);

    return (
        <section className="card">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h2 className="card-title">Your fixed commitments</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Job, sports or other weekly slots. Recommendations avoid courses that clash with them.
                    </p>
                </div>
                {!adding && (
                    <button
                        type="button"
                        onClick={() => setAdding(true)}
                        className="btn-sm btn-soft shrink-0"
                    >
                        <Plus className="size-3.5"/> Add
                    </button>
                )}
            </div>

            {adding && <CommitmentForm onDone={() => setAdding(false)}/>}

            {profile.commitments.length > 0 ? (
                <ul className="mt-4 divide-y divide-slate-100">
                    {profile.commitments.map((commitment) => (
                        <li key={commitment.id} className="flex items-center justify-between gap-3 py-2.5">
                            <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900 truncate">{commitment.label}</div>
                                <div className="text-2xs text-slate-500">
                                    {commitment.day} {commitment.start}–{commitment.end}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => removeCommitment(commitment.id)}
                                className="icon-btn"
                                aria-label={`Remove ${commitment.label}`}
                            >
                                <X className="size-4"/>
                            </button>
                        </li>
                    ))}
                </ul>
            ) : (
                !adding && <p className="empty-note mt-4">No commitments yet.</p>
            )}
        </section>
    );
}

function PlannedCoursesCard({courses, clashingIds}) {
    const {togglePlan} = useAppState();
    return (
        <section className="card-flush">
            <div className="px-5 pt-5 pb-2">
                <h2 className="card-title">Planned courses</h2>
            </div>
            {courses.length === 0 ? (
                <div className="px-5 pb-6 pt-2 text-center">
                    <CalendarDays className="size-7 text-slate-300 mx-auto"/>
                    <p className="text-sm text-slate-500 mt-2">No courses yet.</p>
                    <div className="flex flex-col sm:flex-row gap-2 justify-center mt-4">
                        <Link to="/matches" className="btn btn-primary">
                            See recommendations
                        </Link>
                        <Link to="/courses" className="btn btn-secondary">
                            Browse catalog
                        </Link>
                    </div>
                </div>
            ) : (
                <ul className="divide-y divide-slate-100">
                    {courses.map((course) => (
                        <li key={course.course_id} className="px-5 py-4 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <Link to={`/courses/${course.course_id}`}
                                      className="text-sm font-semibold text-slate-900 hover:text-blue-700">
                                    {course.course_name}
                                </Link>
                                <div className="flex flex-wrap gap-1.5 mt-1.5">
                                    {course.ects != null && <Tag>{ectsLabel(course.ects)}</Tag>}
                                    {course.workload_hours_per_week != null &&
                                        <Tag>{hoursLabel(course.workload_hours_per_week, ' h')}</Tag>}
                                    {clashingIds.has(course.course_id) && <Tag tone="amber">Clash</Tag>}
                                </div>
                                <div
                                    className="text-2xs text-slate-500 mt-1.5">{formatSchedule(course.offering.schedule)}</div>
                            </div>
                            <button
                                type="button"
                                onClick={() => togglePlan(course.course_id)}
                                className="icon-btn"
                                aria-label={`Remove ${course.course_name} from plan`}
                            >
                                <Trash2 className="size-4"/>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

function SummaryTile({label, children}) {
    return (
        <section className="card">
            <div className="text-xs text-slate-500">{label}</div>
            {children}
        </section>
    );
}

const LEGEND = [
    {label: 'Course', color: BLOCK_COLORS.course.solid},
    {label: 'Commitment', color: BLOCK_COLORS.commitment.solid},
    {label: 'Clash', color: BLOCK_COLORS.clash.solid},
];

export default function PlanPage() {
    const {profile, plan} = useAppState();
    const {data: courses, error, loading, reload} = useAsync(() => api.listCourses(), []);

    if (loading) return <Loading/>;
    if (error) return <ErrorBox error={error} onRetry={reload}/>;

    const {commitments, targetEcts, maxHoursPerWeek} = profile;
    const planned = courses.filter((c) => plan.includes(c.course_id));
    const ects = sumOf(planned, 'ects');
    const hours = sumOf(planned, 'workload_hours_per_week');
    const incompleteCount = planned.filter((c) => c.ects == null || !c.offering.schedule?.length).length;
    const clashes = findClashes(planned, commitments);
    const clashingIds = new Set(clashes.flatMap((c) => c.ids));
    const ectsProgressPercent = Math.min(100, Math.round((ects / targetEcts) * 100));
    const blocks = toBlocks(planned, commitments);

    return (
        <div>
            <div className="eyebrow">{CURRENT_SEMESTER.label}</div>
            <h1 className="page-title mt-2">My semester plan</h1>
            <p className="lead mt-2">
                Collect the courses you are considering, add your fixed commitments, and check credits, workload
                and clashes at a glance.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6">
                <SummaryTile label="Credits">
                    <div className="text-2xl font-extrabold text-slate-900 mt-1">
                        {ects} <span className="text-sm font-semibold text-slate-400">/ {targetEcts} ECTS</span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full mt-3 overflow-hidden">
                        <div
                            className={`h-full rounded-full ${ects > targetEcts ? 'bg-amber-600' : 'bg-blue-600'}`}
                            style={{width: `${ectsProgressPercent}%`}}
                        />
                    </div>
                </SummaryTile>
                <SummaryTile label="Expected workload">
                    <div className="text-2xl font-extrabold text-slate-900 mt-1">
                        ~{hours} <span className="text-sm font-semibold text-slate-400">h / week</span>
                    </div>
                    {maxHoursPerWeek > 0 && hours > maxHoursPerWeek && (
                        <p className="text-xs text-amber-700 mt-2">Above your limit of {maxHoursPerWeek} h.</p>
                    )}
                </SummaryTile>
                <SummaryTile label="Timetable clashes">
                    <div
                        className={`text-2xl font-extrabold mt-1 ${clashes.length ? 'text-amber-700' : 'text-slate-900'}`}>{clashes.length}</div>
                </SummaryTile>
            </div>

            {incompleteCount > 0 && (
                <p className="mt-4 text-xs text-slate-500">
                    {incompleteCount} planned {plural(incompleteCount, 'course has', 'courses have')} no ECTS or lecture
                    times in TUMonline yet, so the totals and clash check may be incomplete.
                </p>
            )}

            {clashes.length > 0 && (
                <div
                    className="mt-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 space-y-1">
                    {clashes.map((clash) => (
                        <p key={clash.ids.join('-')} className="flex gap-2">
                            <AlertTriangle className="size-4 mt-0.5 shrink-0 text-amber-600"/>
                            <span>
                                <strong>{clash.a}</strong> clashes with <strong>{clash.b}</strong>.
                            </span>
                        </p>
                    ))}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
                <div className="lg:col-span-5 space-y-6 min-w-0">
                    <PlannedCoursesCard courses={planned} clashingIds={clashingIds}/>
                    <CommitmentsCard/>
                </div>
                <section className="card lg:col-span-7 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                        <h2 className="card-title">Weekly timetable</h2>
                        <div className="flex items-center gap-3 text-2xs text-slate-500">
                            {LEGEND.map(({label, color}) => (
                                <span key={label} className="inline-flex items-center gap-1">
                                    <span className={`size-2.5 rounded-sm ${color}`}/> {label}
                                </span>
                            ))}
                        </div>
                    </div>
                    {blocks.length ? (
                        <Timetable blocks={blocks} clashingIds={clashingIds}/>
                    ) : (
                        <p className="text-sm text-slate-400 py-10 text-center">Add courses or commitments to see your
                            week.</p>
                    )}
                </section>
            </div>
        </div>
    );
}
