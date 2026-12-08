import {Link} from '../lib/router';
import {ALL_DAYS} from '../lib/schedule';
import {formatGrade, gradeTone} from '../lib/format';
import {MatchScore, PlanToggleButton, Rating, Stat, Tag, WorkloadTag} from './ui';

// 'Mon, Thu': each weekday once, in week order
const lectureDays = (schedule) => ALL_DAYS.filter((day) => schedule.some((slot) => slot.day === day)).join(', ');

const GRADE_TAG_TONES = {good: 'good', weak: 'weak', neutral: 'type'};

export default function RecommendationCard({rank, result, clashWith}) {
    const {course, match, reasons, cautions, blocked_by: blockedBy} = result;
    const {rating} = course;
    const averageGrade = course.grade_summary.average_grade;
    const schedule = course.offering.schedule || [];
    const clashLabel = blockedBy[0] ? `your ${blockedBy[0]}` : clashWith;
    const coursePath = `/courses/${course.course_id}`;

    return (
        <li className="rec">
            <span className="rec__rank">{rank}</span>
            <div className="rec__body">
                <div className="rec__head">
                    <div>
                        <Link to={coursePath} className="course-link course-link--lg">{course.course_name}</Link>
                        <div className="tag-list rec__tags">
                            <WorkloadTag workload={course.workload}/>
                            {averageGrade != null && (
                                <Tag tone={GRADE_TAG_TONES[gradeTone(averageGrade)]}>
                                    Avg. grade {formatGrade(averageGrade)}
                                </Tag>
                            )}
                            {clashLabel && <Tag tone="warn">Clashes with {clashLabel}</Tag>}
                            {!clashLabel && schedule.length > 0 && <Tag tone="good">No clashes</Tag>}
                        </div>
                    </div>
                    <MatchScore match={match}/>
                </div>

                <dl className="stats">
                    <Stat label="Type" value={course.course_type || '—'} text/>
                    <Stat label="ECTS" value={course.ects ?? '—'}/>
                    <Stat
                        label="Student rating"
                        value={rating.average == null ? '—' : <Rating value={rating.average}/>}
                        sub={`${rating.count} ${rating.count === 1 ? 'review' : 'reviews'}`}
                    />
                    <Stat
                        label="Days"
                        value={schedule.length ? lectureDays(schedule) : 'Not published yet'}
                        text
                    />
                </dl>

                <div className="fit-grid">
                    <div>
                        <h3 className="fit-title fit-title--good">Why it fits you</h3>
                        <ul className="bullets">
                            {reasons.slice(0, 2).map((reason) => <li key={reason.title}>{reason.short}</li>)}
                        </ul>
                    </div>
                    <div>
                        <h3 className="fit-title fit-title--caution">Be cautious of</h3>
                        {cautions.length ? (
                            <ul className="bullets">
                                {cautions.slice(0, 2).map((caution) => <li key={caution.title}>{caution.text}</li>)}
                            </ul>
                        ) : (
                            <p className="hint">Nothing stands out for your profile.</p>
                        )}
                    </div>
                </div>

                <div className="button-row">
                    <PlanToggleButton courseId={course.course_id}/>
                    <Link to={coursePath} className="link link--strong">View full analysis →</Link>
                </div>
            </div>
        </li>
    );
}
