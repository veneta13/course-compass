import {AlertTriangle, Check, Info, Loader2, Plus} from 'lucide-react';
import {Link} from '../lib/router';
import {ectsLabel} from '../lib/format';
import {useAppState} from '../state/AppState';

export function Field({label, children}) {
    return (
        <label className="block">
            <span className="field-label">{label}</span>
            {children}
        </label>
    );
}

const TAG_TONES = {
    slate: 'bg-white text-slate-700 border-slate-200',
    blue: 'bg-blue-50 text-blue-800 border-blue-200/70',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
};

export function Tag({children, tone = 'slate'}) {
    return <span className={`tag ${TAG_TONES[tone]}`}>{children}</span>;
}

export function CourseTags({course}) {
    return (
        <>
            {course.ects != null && <Tag>{ectsLabel(course.ects)}</Tag>}
            {course.course_type && <Tag>{course.course_type}</Tag>}
            {course.language && <Tag>{course.language}</Tag>}
        </>
    );
}

export function PlanToggleButton({courseId, addLabel, className = ''}) {
    const {plan, togglePlan} = useAppState();
    const planned = plan.includes(courseId);
    return (
        <button
            type="button"
            onClick={() => togglePlan(courseId)}
            data-active={planned || undefined}
            className={`btn-sm btn-toggle ${className}`}
        >
            {planned ? <Check className="size-3.5"/> : <Plus className="size-3.5"/>}
            {planned ? 'In plan' : addLabel}
        </button>
    );
}

// `inputProps` and `dropZoneProps` come from useFileDrop
export function DropZone({icon, label, mobileLabel, hint, dragging, inputProps, dropZoneProps, accept, multiple}) {
    return (
        <>
            <input {...inputProps} accept={accept} multiple={multiple}/>
            <div {...dropZoneProps} data-active={dragging || undefined} className="drop-zone">
                <div className="size-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 mb-3">
                    {icon}
                </div>
                <p className="text-sm text-slate-700 font-medium">
                    <span className="hidden sm:inline">{label}, or </span>
                    <span className="text-blue-600 underline font-semibold">
                        <span className="sm:hidden">{mobileLabel}</span>
                        <span className="hidden sm:inline">browse</span>
                    </span>
                </p>
                <p className="text-xs text-slate-400 mt-1.5">{hint}</p>
            </div>
        </>
    );
}

export function MatchBadge({match, size = 'md'}) {
    const tone = match >= 80 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700';
    const large = size === 'lg';
    return (
        <div
            className={`inline-flex items-center gap-2 rounded-xl shrink-0 ${tone} ${large ? 'px-5 py-3' : 'px-4 py-2'}`}>
            <span className={`font-extrabold tracking-tight ${large ? 'text-3xl' : 'text-2xl'}`}>{match}%</span>
            <span className="text-2xs font-semibold leading-tight">
                match
                <br/>
                for you
            </span>
        </div>
    );
}

export function StatTile({label, value, sub}) {
    return (
        <div className="stat-tile">
            <div className="text-2xs text-slate-500">{label}</div>
            <div className="text-base font-bold text-slate-900 mt-0.5 truncate">
                {value}
                {sub && <span className="text-2xs font-normal text-slate-400"> · {sub}</span>}
            </div>
        </div>
    );
}

export function BackLink({to, children}) {
    return (
        <Link to={to}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 transition">
            <span aria-hidden>‹</span> {children}
        </Link>
    );
}

export function Loading({label = 'Loading…'}) {
    return (
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
            <Loader2 className="size-4 animate-spin text-blue-600"/>
            {label}
        </div>
    );
}

export function ErrorBox({error, onRetry}) {
    return (
        <div
            className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-center justify-between gap-4">
            <span>Something went wrong: {error?.message || String(error)}</span>
            {onRetry && (
                <button type="button" onClick={onRetry} className="font-semibold underline cursor-pointer">
                    Try again
                </button>
            )}
        </div>
    );
}

const WARNING_STYLE = {box: 'bg-amber-50/80', icon: 'text-amber-600', label: 'text-amber-700', Icon: AlertTriangle};
const CAUTION_STYLES = {
    high: {...WARNING_STYLE, name: 'High'},
    medium: {...WARNING_STYLE, name: 'Medium'},
    low: {box: 'bg-slate-50', icon: 'text-slate-500', label: 'text-slate-600', Icon: Info, name: 'Low'},
};

export function CautionItem({caution, detailed = false}) {
    const style = CAUTION_STYLES[caution.level] || CAUTION_STYLES.low;
    const {Icon} = style;
    if (!detailed) {
        return (
            <li className="flex gap-2 text-xs text-slate-700 leading-relaxed">
                <Icon className={`size-3.5 mt-0.5 shrink-0 ${style.icon}`}/>
                <span>{caution.text}</span>
            </li>
        );
    }
    return (
        <div className={`rounded-xl p-4 flex gap-3 ${style.box}`}>
            <Icon className={`size-4 mt-0.5 shrink-0 ${style.icon}`}/>
            <div>
                <div className="text-sm">
                    <span className={`font-semibold ${style.label}`}>{style.name}</span>
                    <span className="text-slate-400"> · </span>
                    <span className="font-semibold text-slate-900">{caution.title}</span>
                </div>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{caution.text}</p>
            </div>
        </div>
    );
}

export function StarIcon({filled, className}) {
    return (
        <svg viewBox="0 0 20 20" className={`${className} ${filled ? 'text-amber-400' : 'text-slate-200'}`}
             fill="currentColor" aria-hidden>
            <path d="M10 1.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.5 7.7l5.9-.9z"/>
        </svg>
    );
}

export function Stars({value, size = 'size-4'}) {
    return (
        <span className="inline-flex items-center" aria-label={`${value} out of 5`}>
            {[1, 2, 3, 4, 5].map((i) => <StarIcon key={i} filled={i <= Math.round(value)} className={size}/>)}
        </span>
    );
}
