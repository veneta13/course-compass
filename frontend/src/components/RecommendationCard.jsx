import {Check, ChevronRight} from 'lucide-react';
import {Link} from '../lib/router';
import {formatGrade, formatPercent, formatRating, hoursLabel} from '../lib/format';
import {formatSchedule} from '../lib/schedule';
import {CautionItem, CourseTags, MatchBadge, PlanToggleButton, StatTile, Tag} from './ui';

export default function RecommendationCard({rank, result, clashWith}) {
    const {course, match, reasons, cautions, blocked_by: blockedBy} = result;
    const grades = course.grade_summary;
    const clashLabel = blockedBy[0] ? `your ${blockedBy[0]}` : clashWith;
    const coursePath = `/courses/${course.course_id}`;

    return (
        <article className="card">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
                <div className="flex items-start gap-3 min-w-0">
                    <span
                        className="size-7 sm:size-8 rounded-full bg-slate-900 text-white text-sm font-bold flex items-center justify-center shrink-0">
                        {rank}
                    </span>
                    <div className="min-w-0">
                        <Link to={coursePath}
                              className="section-title hover:text-blue-700 transition">
                            {course.course_name}
                        </Link>
                        <div className="flex flex-wrap gap-1.5 mt-2">
                            <CourseTags course={course}/>
                            {clashLabel
                                ? <Tag tone="amber">Clashes with {clashLabel}</Tag>
                                : <Tag>{formatSchedule(course.offering.schedule)}</Tag>}
                        </div>
                    </div>
                </div>
                <div className="self-start sm:self-auto ml-10 sm:ml-0">
                    <MatchBadge match={match}/>
                </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 mt-5">
                <StatTile label="Pass rate" value={formatPercent(grades.pass_rate)}/>
                <StatTile label="Average grade" value={formatGrade(grades.average_grade)}/>
                <StatTile label="Workload" value={hoursLabel(course.workload_hours_per_week)}/>
                <StatTile label="Student rating" value={formatRating(course.rating)}
                          sub={`${course.rating.count} reviews`}/>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
                <div className="rounded-xl bg-emerald-50/70 p-4">
                    <h3 className="text-xs font-semibold text-emerald-800 mb-2">Why it fits you</h3>
                    <ul className="space-y-2">
                        {reasons.slice(0, 2).map((reason) => (
                            <li key={reason.title} className="flex gap-2 text-xs text-slate-700 leading-relaxed">
                                <Check className="size-3.5 mt-0.5 shrink-0 text-emerald-600"/>
                                <span>{reason.short}</span>
                            </li>
                        ))}
                    </ul>
                </div>
                <div className="rounded-xl bg-amber-50/70 p-4">
                    <h3 className="text-xs font-semibold text-amber-800 mb-2">Be cautious of</h3>
                    {cautions.length ? (
                        <ul className="space-y-2">
                            {cautions.slice(0, 2).map((caution) => <CautionItem key={caution.title}
                                                                                caution={caution}/>)}
                        </ul>
                    ) : (
                        <p className="text-xs text-slate-600">Nothing stands out for your profile.</p>
                    )}
                </div>
            </div>

            <div
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-4 pt-4 border-t border-slate-100">
                <p className="text-xs text-slate-500 leading-relaxed">
                    {course.review_summary?.oneLiner && `Students say: ${course.review_summary.oneLiner}`}
                </p>
                <div className="flex gap-2 shrink-0">
                    <PlanToggleButton
                        courseId={course.course_id}
                        addLabel="Add to plan"
                        className="flex-1 sm:flex-none"
                    />
                    <Link
                        to={coursePath}
                        className="btn-sm btn-soft flex-1 sm:flex-none"
                    >
                        View full analysis <ChevronRight className="size-3.5"/>
                    </Link>
                </div>
            </div>
        </article>
    );
}
