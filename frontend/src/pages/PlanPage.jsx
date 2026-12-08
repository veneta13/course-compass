import {useState} from 'react';
import {api} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {useAppState} from '../state/AppState';
import {Link} from '../lib/router';
import {ALL_DAYS, findClashes, sessionsOf, toMinutes, WEEKDAYS} from '../lib/schedule';
import {ectsLabel, isHeavy, plural, shortCourseName, sumOf, workloadLabel} from '../lib/format';
import {ErrorBox, Field, Loading, PageHead, Section} from '../components/ui';

const FIRST_HOUR = 8;
const MIN_LAST_HOUR = 18;
const COURSE_COLORS = 3; // .tt-block[data-color="0..2"] in plan.css

// Everything shown in the timetable: course sessions and commitments, in one shape.
function toBlocks(courses, commitments) {
    const courseBlocks = courses.flatMap((course, index) => sessionsOf(course).map((session) => ({
        key: `${course.course_id}-${session.day}-${session.start}`,
        id: course.course_id,
        kind: 'course',
        color: index % COURSE_COLORS,
        title: shortCourseName(course.course_name),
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

// A block links to its course page; commitments have no page.
function BlockLink({block, ...props}) {
    return block.link ? <Link to={block.link} {...props}/> : <div {...props}/>;
}

function Timetable({blocks, clashingIds}) {
    const blocksOn = (day) => blocks.filter((b) => b.day === day);
    const days = blocks.some((b) => !WEEKDAYS.includes(b.day)) ? ALL_DAYS : WEEKDAYS;
    const latestEnd = Math.max(...blocks.map((b) => Math.ceil(toMinutes(b.end) / 60)), MIN_LAST_HOUR);
    const lastHour = Math.min(latestEnd, 24);
    const hourCount = lastHour - FIRST_HOUR;
    // Position as a share of the visible hours, clamped to them.
    const toPercent = (time) => {
        const minutes = Math.min(Math.max(toMinutes(time), FIRST_HOUR * 60), lastHour * 60);
        return ((minutes - FIRST_HOUR * 60) / (hourCount * 60)) * 100;
    };
    const labelHours = Array.from({length: Math.ceil(hourCount / 2)}, (_, i) => FIRST_HOUR + i * 2);
    const blockProps = (block) => ({
        block,
        'data-kind': block.kind,
        'data-color': block.color,
        'data-clash': clashingIds.has(block.id) || undefined,
        title: `${block.title} · ${block.start}–${block.end}${clashingIds.has(block.id) ? ' · clash' : ''}`,
    });

    return (
        <>
            {/* Grid sizes come from the data, so they are passed as CSS variables. */}
            <div className="timetable" style={{'--days': days.length, '--hours': hourCount}}>
                <div/>
                {days.map((day) => <div key={day} className="timetable__day">{day}</div>)}
                <div className="timetable__times">
                    {labelHours.map((hour) => (
                        <span key={hour} style={{top: `${toPercent(`${hour}:00`)}%`}}>{hour}:00</span>
                    ))}
                </div>
                {days.map((day) => (
                    <div key={day} className="timetable__column">
                        {blocksOn(day).map((block) => {
                            const top = toPercent(block.start);
                            return (
                                <BlockLink
                                    key={block.key}
                                    {...blockProps(block)}
                                    className="tt-block"
                                    style={{top: `${top}%`, height: `${toPercent(block.end) - top}%`}}
                                >
                                    <span className="tt-block__title">{block.title}</span>
                                    <span>{block.start}–{block.end}</span>
                                </BlockLink>
                            );
                        })}
                    </div>
                ))}
            </div>

            {/* Small screens: a list per day */}
            <div className="timetable-list">
                {ALL_DAYS.map((day) => {
                    const dayBlocks = blocksOn(day).sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
                    if (!dayBlocks.length) return null;
                    return (
                        <div key={day}>
                            <h3 className="field__label">{day}</h3>
                            <ul className="stack timetable-list__day">
                                {dayBlocks.map((block) => (
                                    <li key={block.key}>
                                        <BlockLink {...blockProps(block)} className="tt-block tt-block--row">
                                            <span>{block.start}–{block.end}</span>
                                            <span className="tt-block__title">{block.title}</span>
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

const EMPTY_COMMITMENT = {label: '', day: 'Mon', start: '09:00', end: '17:00'};

function CommitmentForm() {
    const {addCommitment} = useAppState();
    const [commitment, setCommitment] = useState(EMPTY_COMMITMENT);
    const update = (patch) => setCommitment({...commitment, ...patch});
    const endsAfterStart = toMinutes(commitment.end) > toMinutes(commitment.start);
    const valid = commitment.label.trim() && endsAfterStart;

    const submit = (e) => {
        e.preventDefault();
        if (!valid) return;
        addCommitment({...commitment, label: commitment.label.trim()});
        setCommitment(EMPTY_COMMITMENT);
    };

    return (
        <form onSubmit={submit} className="stack plan-form">
            <div className="form-row">
                <Field label="What is it?" className="field--wide">
                    <input
                        value={commitment.label}
                        onChange={(e) => update({label: e.target.value})}
                        placeholder="e.g. Part-time job"
                        className="input"
                    />
                </Field>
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
                    <input type="time" step="900" value={commitment.end}
                           onChange={(e) => update({end: e.target.value})} className="input"/>
                </Field>
                <button type="submit" disabled={!valid} className="btn btn--primary">Add</button>
            </div>
            {commitment.label && !endsAfterStart &&
                <p className="error-text">The end time must be after the start time.</p>}
        </form>
    );
}

function Commitments() {
    const {profile, removeCommitment} = useAppState();
    return (
        <Section title="Your fixed commitments">
            {profile.commitments.length > 0 ? (
                <ul className="rows">
                    {profile.commitments.map((commitment) => (
                        <li key={commitment.id} className="row">
                            <strong className="row__main">{commitment.label}</strong>
                            <span className="row__end">
                                {commitment.day} {commitment.start}–{commitment.end}
                                <button
                                    type="button"
                                    onClick={() => removeCommitment(commitment.id)}
                                    className="link"
                                    aria-label={`Remove ${commitment.label}`}
                                >
                                    Remove
                                </button>
                            </span>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="hint">A job, sports or other weekly slots. Recommendations avoid courses that clash with
                    them.</p>
            )}
            <CommitmentForm/>
        </Section>
    );
}

function PlannedCourses({courses, clashingIds, targetEcts}) {
    const {togglePlan} = useAppState();
    const ects = sumOf(courses, 'ects');
    const heavyCount = courses.filter(isHeavy).length;
    const incompleteCount = courses.filter((c) => c.ects == null || !c.offering.schedule?.length).length;

    return (
        <Section title="Planned courses">
            {courses.length > 0 && (
                <>
                    <ul className="rows">
                        {courses.map((course) => (
                            <li key={course.course_id} className="row">
                                <Link to={`/courses/${course.course_id}`} className="course-link row__main">
                                    {course.course_name}
                                </Link>
                                <span className="row__end">
                                    {clashingIds.has(course.course_id) && <span className="plan-clash">Clash</span>}
                                    <span className="row__meta">
                                        {[ectsLabel(course.ects), course.workload && workloadLabel(course.workload)].filter(Boolean).join(' · ')}
                                    </span>
                                    <button type="button" onClick={() => togglePlan(course.course_id)} className="link"
                                            aria-label={`Remove ${course.course_name} from plan`}>
                                        Remove
                                    </button>
                                </span>
                            </li>
                        ))}
                    </ul>
                    <p className="hint plan-totals">
                        {ects} of {targetEcts} ECTS · {heavyCount} heavy {plural(heavyCount, 'course')}
                        {heavyCount > 1 && ', which is a lot for one semester'}
                        {incompleteCount > 0 && ` · ${incompleteCount} without ECTS or lecture times yet, so totals may be incomplete`}
                    </p>
                </>
            )}
            {courses.length === 0 && <p className="hint">No courses yet.</p>}
            <div className="button-row button-row--tight plan-links">
                <Link to="/matches" className="btn btn--secondary">See recommendations</Link>
                <Link to="/courses" className="btn btn--secondary">Browse catalog</Link>
            </div>
        </Section>
    );
}

export default function PlanPage() {
    const {profile, plan} = useAppState();
    const {data: courses, error, loading, reload} = useAsync(() => api.listCourses(), []);

    if (loading) return <Loading/>;
    if (error) return <ErrorBox error={error} onRetry={reload}/>;

    const {commitments, targetEcts} = profile;
    const planned = courses.filter((c) => plan.includes(c.course_id));
    const clashes = findClashes(planned, commitments);
    const clashingIds = new Set(clashes.flatMap((c) => c.ids));
    const blocks = toBlocks(planned, commitments);

    return (
        <div>
            <PageHead title="My semester plan"/>

            <Section title="Weekly timetable">
                {clashes.length > 0 && (
                    <ul className="alert alert--warn plan-clashes">
                        {clashes.map((clash) => (
                            <li key={clash.ids.join('-')}>
                                <strong>{clash.a}</strong> clashes with <strong>{clash.b}</strong>.
                            </li>
                        ))}
                    </ul>
                )}
                {blocks.length
                    ? <Timetable blocks={blocks} clashingIds={clashingIds}/>
                    : <p className="hint">Add courses or commitments to see your week.</p>}
            </Section>

            <PlannedCourses courses={planned} clashingIds={clashingIds} targetEcts={targetEcts}/>
            <Commitments/>
        </div>
    );
}
