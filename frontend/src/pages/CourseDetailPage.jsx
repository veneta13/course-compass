import {useState} from 'react';
import {api, profileKey} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {hasRecommendationInputs, useAppState} from '../state/AppState';
import {ectsLabel, formatDate, shortCourseName, sumOf, workloadLabel} from '../lib/format';
import {courseClashesWithSlot, coursesClash, formatPeriod, formatSession, formatSlotLong} from '../lib/schedule';
import {CURRENT_SEMESTER, DEGREE} from '../config';
import {Link} from '../lib/router';
import {BackLink, CourseStats, CourseTags, ErrorBox, Loading, MatchScore, Section, Stars, Tag} from '../components/ui';
import {GradeDistributionChart} from '../components/charts';
import {GradeDistributionForm, ReviewForm} from '../components/ContributeForms';

const REVIEWS_PREVIEW_COUNT = 3;

export default function CourseDetailPage({courseId}) {
    const {profile} = useAppState();
    const {data: course, error, loading, reload} = useAsync(() => api.getCourse(courseId), [courseId]);
    const hasProfile = hasRecommendationInputs(profile);
    const {data: result} = useAsync(
        () => (hasProfile ? api.getCourseMatch(courseId, profile) : Promise.resolve(null)),
        [courseId, hasProfile, profileKey(profile)],
    );
    // Needed for "Fits your semester": the other courses in the plan.
    const {data: allCourses} = useAsync(() => api.listCourses(), []);

    if (loading && !course) return <Loading/>;
    if (error) return <ErrorBox error={error} onRetry={reload}/>;

    const reasons = hasProfile ? result?.reasons || [] : [];
    const cautions = result?.cautions || [];
    // Without a profile we can only list the prerequisites, not check them.
    const prerequisites = result?.prerequisites || course.prerequisites.map((p) => ({
        name: p.name,
        status: 'unknown',
        detail: p.recommended_only ? 'Recommended' : 'Expected',
    }));

    return (
        <div>
            <BackLink to={hasProfile ? '/matches' : '/courses'}>
                {hasProfile ? 'Your matches' : 'Course catalog'}
            </BackLink>

            <div className="tag-list">
                <CourseTags course={course}/>
                <Tag>Offered in {CURRENT_SEMESTER.short.toLowerCase()}</Tag>
            </div>
            <div className="course-head">
                <h1 className="page-title page-title--ink">{course.course_name}</h1>
                {hasProfile && result?.match != null && <MatchScore match={result.match}/>}
            </div>

            <CourseStats course={course} large/>

            <div className="with-aside course-layout">
                <aside className="aside">
                    <Facts course={course}/>
                    <SemesterFit course={course} allCourses={allCourses || []}/>
                </aside>
                <div>
                    {reasons.length > 0 && (
                        <Section title="Why we recommend it">
                            <Points items={reasons.map((r) => ({title: r.title, text: r.text}))}/>
                        </Section>
                    )}
                    {cautions.length > 0 && (
                        <Section title="What to be cautious of">
                            <Points items={cautions}/>
                        </Section>
                    )}

                    <Section title="About this course">
                        <p className="course-about">
                            {course.module_description || 'TUMonline has no description for this course yet.'}
                        </p>
                        {!hasProfile && (
                            <p className="hint course-about__hint">
                                <Link to="/" className="link">Tell us about your interests</Link> to see how well this
                                course fits you.
                            </p>
                        )}
                    </Section>

                    <Section title="Grade distribution">
                        <GradeDistributionChart summary={course.grade_summary}/>
                    </Section>

                    {prerequisites.length > 0 && (
                        <Section title="Recommended background">
                            <Prerequisites prerequisites={prerequisites}/>
                        </Section>
                    )}
                    {prerequisites.length === 0 && course.prerequisites_text && (
                        <Section title="Recommended background">
                            <p className="course-about course-about--small">{course.prerequisites_text}</p>
                        </Section>
                    )}

                    <ReviewsSection course={course}/>
                    <ContributeSection courseId={course.course_id} onReviewSubmitted={reload}/>
                </div>

            </div>
        </div>
    );
}

// What each prerequisite colour means; only the ones on screen are explained.
const PREREQUISITE_LEGEND = [
    {statuses: ['met'], text: 'Green: in your record.'},
    {statuses: ['weak'], text: 'Light orange: passed, worth refreshing.'},
    {statuses: ['missing', 'recommended'], text: 'Orange: not in your record.'},
];

// Prerequisites as coloured pills; the full explanation is in the tooltip and for screen readers.
function Prerequisites({prerequisites}) {
    const shown = new Set(prerequisites.map((p) => p.status));
    const legend = PREREQUISITE_LEGEND.filter(({statuses}) => statuses.some((s) => shown.has(s)));
    return (
        <>
            <ul className="tag-list">
                {prerequisites.map((p) => (
                    <li key={p.name} className="tag tag--lg prereq" data-status={p.status} title={p.detail}>
                        {p.name}
                        <span className="sr-only">: {p.detail}</span>
                    </li>
                ))}
            </ul>
            {legend.length > 0 && (
                <p className="hint prereq-legend">
                    {legend.map(({text}) => text).join(' ')}
                </p>
            )}
        </>
    );
}

// Bold title with a line of text under it.
function Points({items}) {
    return (
        <ul className="points">
            {items.map((item) => (
                <li key={item.title}>
                    <h3 className="points__title">{item.title}</h3>
                    <p>{item.text}</p>
                </li>
            ))}
        </ul>
    );
}

function ReviewsSection({course}) {
    const {reviews, review_summary: summary} = course;
    const [showAll, setShowAll] = useState(false);
    const shownReviews = showAll ? reviews : reviews.slice(0, REVIEWS_PREVIEW_COUNT);

    return (
        <Section title="What students say">
            {summary && (
                <div className="opinions">
                    <div>
                        <h3 className="points__title">Positive</h3>
                        <p>{summary.positive}</p>
                    </div>
                    <div>
                        <h3 className="points__title">Negative</h3>
                        <p>{summary.negative}</p>
                    </div>
                </div>
            )}

            {reviews.length > 0 ? (
                <ul className="reviews">
                    {shownReviews.map((review) => (
                        <li key={review.review_id}>
                            <div className="reviews__meta">
                                {review.rating != null && <Stars value={review.rating}/>}
                                <span>{[
                                    review.semester,
                                    review.workload && `${workloadLabel(review.workload)} workload`,
                                ].filter(Boolean).join(', ')}</span>
                            </div>
                            <p>{review.review_text}</p>
                        </li>
                    ))}
                </ul>
            ) : (
                !summary && (
                    <p className="hint">
                        No reviews yet.{' '}
                        <button
                            type="button"
                            onClick={() => document.getElementById('contribute').scrollIntoView({behavior: 'smooth'})}
                            className="link"
                        >
                            Be the first to share your experience.
                        </button>
                    </p>
                )
            )}

            {reviews.length > REVIEWS_PREVIEW_COUNT && (
                <button type="button" onClick={() => setShowAll((shown) => !shown)} className="link link--small">
                    {showAll ? 'Show fewer' : `Show all ${reviews.length} reviews`}
                </button>
            )}
        </Section>
    );
}

const CONTRIBUTE_TABS = [
    {key: 'review', label: 'Rate the course'},
    {key: 'grades', label: 'Share an exam result'},
];

function ContributeSection({courseId, onReviewSubmitted}) {
    const [tab, setTab] = useState('review');
    return (
        <Section title="Took this course?" id="contribute">
            <div className="toggle-row contribute-tabs" role="tablist">
                {CONTRIBUTE_TABS.map(({key, label}) => (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={tab === key}
                        onClick={() => setTab(key)}
                        data-active={tab === key || undefined}
                        className="tab"
                    >
                        {label}
                    </button>
                ))}
            </div>
            {tab === 'review'
                ? <ReviewForm courseId={courseId} onSubmitted={onReviewSubmitted}/>
                : <GradeDistributionForm courseId={courseId}/>}
        </Section>
    );
}

function SemesterFit({course, allCourses}) {
    const {profile, plan, togglePlan} = useAppState();
    const planned = plan.includes(course.course_id);
    const otherPlanned = allCourses.filter((c) => plan.includes(c.course_id) && c.course_id !== course.course_id);
    const clashNames = [
        ...otherPlanned.filter((c) => coursesClash(c, course)).map((c) => shortCourseName(c.course_name)),
        ...profile.commitments.filter((m) => courseClashesWithSlot(course, m)).map((m) => `your ${m.label.toLowerCase()}`),
    ];
    const totalEcts = sumOf(otherPlanned, 'ects') + (Number(course.ects) || 0);

    let clashLine;
    if (clashNames.length) clashLine = `Clashes with ${clashNames.join(' and ')}`;
    else if (!course.offering.schedule?.length) {
        clashLine = course.offering.group_options?.length || course.offering.sessions?.length
            ? "No fixed weekly times, so clashes can't be checked"
            : 'No lecture times published yet';
    } else if (profile.commitments.length === 1) clashLine = `No clash with your ${profile.commitments[0].label.toLowerCase()}`;
    else clashLine = 'No timetable clashes';

    return (
        <div className="panel semester-fit">
            <h2 className="caps">Fits your semester</h2>
            <p>
                {totalEcts} of your {profile.targetEcts} ECTS
                {otherPlanned.length > 0 && ' with your plan'}
                {course.ects == null && ' (this course has no ECTS yet)'}
            </p>
            <p data-clash={clashNames.length > 0 || undefined} className="semester-fit__clash">{clashLine}</p>
            <button
                type="button"
                onClick={() => togglePlan(course.course_id)}
                className={`btn btn--block ${planned ? 'btn--inverse' : 'btn--primary'}`}
            >
                {planned ? 'Remove from plan' : 'Add to plan'}
            </button>
        </div>
    );
}

// Lines for the Schedule fact, from the most detailed information available.
// Rooms are shown per line only when they differ; otherwise once as "Room".
function scheduleLines(offering) {
    const {schedule = [], group_options: options = [], sessions = [], sessions_total: sessionsTotal = 0} = offering;
    const rooms = new Set([...schedule, ...options.flatMap((o) => o.slots), ...sessions].map((x) => x.room).filter(Boolean));
    const roomPerLine = rooms.size > 1;
    const withRoom = (text, room) => (roomPerLine && room ? `${text}, ${room}` : text);

    if (schedule.length) {
        return {roomPerLine, lines: schedule.map((slot) => withRoom(formatSlotLong(slot), slot.room))};
    }
    if (options.length) {
        const lines = options.flatMap((option) => option.slots.map((slot) =>
            withRoom(`${options.length > 1 ? `${option.group}: ` : ''}${formatSlotLong(slot)}`, slot.room)));
        return {roomPerLine, lines: options.length > 1 ? ['Pick one group:', ...lines] : lines};
    }
    if (sessions.length) {
        const lines = sessions.map((session) => withRoom(
            [session.group, formatSession(session), session.note].filter(Boolean).join(', '), session.room));
        if (sessionsTotal > sessions.length) lines.push(`and ${sessionsTotal - sessions.length} more dates`);
        return {roomPerLine, lines};
    }
    return {roomPerLine: false, lines: ['Times not published yet']};
}

function Facts({course}) {
    const {offering} = course;
    const schedule = scheduleLines(offering);
    const facts = [
        ['Schedule', schedule.lines.map((line) => <span key={line} className="facts__line">{line}</span>)],
        offering.period && ['Dates', formatPeriod(offering.period)],
        offering.room && !schedule.roomPerLine && ['Room', offering.room],
        course.assessment_type && ['Assessment', course.assessment_type],
        course.team_size && ['Team size', course.team_size],
        offering.lecturer && ['Lecturer', offering.lecturer.replace(/; /g, ', ')],
        course.ects != null && ['Credits', ectsLabel(course.ects)],
        course.applications_close && ['Applications close', formatDate(course.applications_close)],
        ['Counts towards', course.degree_groups?.length ? course.degree_groups.join(', ') : DEGREE.degree_name],
        ['Module', course.module_code || course.course_id],
    ].filter(Boolean);

    return (
        <div className="box">
            <h2 className="caps course-facts__title">Course facts</h2>
            <dl className="facts facts--stacked">
                {facts.map(([label, value]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}
