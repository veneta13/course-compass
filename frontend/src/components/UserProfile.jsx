import {useState} from 'react';
import {BookOpen, Edit3, Plus, Save, Sparkles, Trash2, TrendingUp, User, X} from 'lucide-react';
import {useAppState} from '../state/AppState';
import {BackLink, ErrorBox, Field, Loading} from './ui';
import {Link} from '../lib/router';
import {api} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {initialsOf, sumOf} from '../lib/format';


const TIME_COMMITMENT_OPTIONS = [
    'Full-time Study (0h external work)',
    'Working Student (10-15h / week)',
    'Working Student (15-20h / week)',
    'Working Student (20+ h / week)',
    'Part-time / Internship',
    'Family & Personal Commitments',
];

const EDITABLE_TEXT_FIELDS = [
    {key: 'firstName', label: 'First Name'},
    {key: 'lastName', label: 'Last Name'},
    {key: 'email', label: 'TUM Email', type: 'email'},
    {key: 'degreeProgram', label: 'Degree Program'},
    {key: 'specialization', label: 'Specialization Focus'},
];

const NEW_COURSE_SEMESTER = 'Winter 2026/27';

const byCourseId = (a, b) => a.course_id.localeCompare(b.course_id);

const parseGrade = (grade) => parseFloat(grade);

function averageGrade(courses) {
    const graded = courses.filter((c) => c.grade && !isNaN(parseGrade(c.grade)) && Number(c.ects) > 0);
    if (!graded.length) return '—';
    const weightedSum = graded.reduce((sum, c) => sum + parseGrade(c.grade) * Number(c.ects), 0);
    return (weightedSum / sumOf(graded, 'ects')).toFixed(2);
}

function gradeBadgeClass(grade) {
    const value = parseGrade(grade);
    if (value <= 1.3) return 'bg-emerald-50 text-emerald-700 border border-emerald-200/60';
    if (value <= 2.0) return 'bg-blue-50 text-blue-700 border border-blue-200/60';
    return 'bg-amber-50 text-amber-700 border border-amber-200/60';
}

export default function UserProfile() {
    const {profile, updateProfile} = useAppState();
    const [isEditing, setIsEditing] = useState(false);
    const [draft, setDraft] = useState(profile);

    const startEditing = () => {
        setDraft(profile);
        setIsEditing(true);
    };

    const saveDraft = (e) => {
        e.preventDefault();
        const {firstName, lastName, email, degreeProgram, specialization, timeCommitment, targetEcts} = draft;
        updateProfile({
            firstName,
            lastName,
            email,
            degreeProgram,
            specialization,
            timeCommitment,
            targetEcts: Number(targetEcts) || profile.targetEcts,
        });
        setIsEditing(false);
    };

    return (
        <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <BackLink to="/">Back to course finder</BackLink>
                    <h1 className="page-title mt-2">Student Profile & Academic Records</h1>
                    <p className="lead mt-2">
                        Manage your academic progress, TUM curriculum constraints, and recommendation preferences.
                    </p>
                </div>

                <div className="flex items-center gap-3">
                    {isEditing ? (
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setIsEditing(false)}
                                className="btn btn-ghost"
                            >
                                <X className="size-3.5"/>
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={saveDraft}
                                className="btn btn-primary"
                            >
                                <Save className="size-3.5"/>
                                Save Changes
                            </button>
                        </div>
                    ) : (
                        <button
                            type="button"
                            onClick={startEditing}
                            className="btn btn-secondary"
                        >
                            <Edit3 className="size-3.5"/>
                            Edit Profile
                        </button>
                    )}
                </div>
            </div>

            <ProfileSummaryCard profile={profile}/>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                <div className="space-y-6">
                    <section className="card">
                        <h3 className="card-title mb-4 flex items-center gap-2">
                            <User className="size-4 text-blue-600"/>
                            Student Details
                        </h3>
                        {isEditing
                            ? <StudentDetailsForm draft={draft} setDraft={setDraft} onSubmit={saveDraft}/>
                            : <StudentDetails profile={profile}/>}
                    </section>
                    <SkillsCard/>
                </div>
                <div className="lg:col-span-2 space-y-6 min-w-0">
                    <CompletedCoursesCard/>
                </div>
            </div>
        </div>
    );
}

function ProfileSummaryCard({profile}) {
    const earnedEcts = sumOf(profile.completedCourses, 'ects');
    const degreeEcts = profile.degreeEcts || 120;
    const progressPercent = Math.min(100, Math.round((earnedEcts / degreeEcts) * 100));
    const fullName = [profile.firstName, profile.lastName].filter(Boolean).join(' ');

    return (
        <section className="card">
            <div
                className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 pb-6 border-b border-slate-100">
                <div className="flex items-center gap-4">
                    <div
                        className="size-16 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white font-bold text-2xl flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
                        {initialsOf(profile, '?')}
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-slate-900 tracking-tight">{fullName || 'Your name'}</h2>
                        <p className="text-sm font-medium text-slate-600 mt-0.5">
                            {profile.degreeProgram} · Semester {profile.currentSemester}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">{profile.faculty}</p>
                    </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 w-full md:w-auto">
                    <SummaryStat label="Completed ECTS" valueClass="text-lg font-extrabold text-blue-600 mt-0.5">
                        {earnedEcts} / {profile.degreeEcts}
                    </SummaryStat>
                    <SummaryStat label="Average Grade" valueClass="text-lg font-extrabold text-emerald-600 mt-0.5">
                        {averageGrade(profile.completedCourses)}
                    </SummaryStat>
                    <SummaryStat label="Target Graduation" valueClass="text-sm font-bold text-slate-700 mt-1"
                                 className="col-span-2 sm:col-span-1">
                        {profile.targetGraduation || '—'}
                    </SummaryStat>
                </div>
            </div>

            <div className="mt-6">
                <div className="flex justify-between items-center text-xs font-semibold mb-2">
                    <span className="text-slate-600 flex items-center gap-1.5">
                        <TrendingUp className="size-3.5 text-blue-600"/>
                        Degree Progress ({progressPercent}%)
                    </span>
                    <span
                        className="text-slate-400">{Math.max(0, profile.degreeEcts - earnedEcts)} ECTS remaining</span>
                </div>
                <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden p-0.5 border border-slate-200/60">
                    <div
                        className="h-full bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full transition-all duration-500"
                        style={{width: `${progressPercent}%`}}
                    />
                </div>
            </div>
        </section>
    );
}

function SummaryStat({label, valueClass, className = '', children}) {
    return (
        <div className={`stat-tile text-center ${className}`}>
            <span className="caps-label block">{label}</span>
            <span className={`${valueClass} block`}>{children}</span>
        </div>
    );
}

function StudentDetailsForm({draft, setDraft, onSubmit}) {
    const update = (patch) => setDraft({...draft, ...patch});
    return (
        <form onSubmit={onSubmit} className="space-y-3.5">
            {EDITABLE_TEXT_FIELDS.map(({key, label, type = 'text'}) => (
                <Field key={key} label={label}>
                    <input type={type} value={draft[key]} onChange={(e) => update({[key]: e.target.value})}
                           className="input"/>
                </Field>
            ))}
            <Field label="Time Commitment">
                <select value={draft.timeCommitment} onChange={(e) => update({timeCommitment: e.target.value})}
                        className="input">
                    {TIME_COMMITMENT_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
            </Field>
            <Field label="Target ECTS Per Semester">
                <input
                    type="number"
                    value={draft.targetEcts}
                    onChange={(e) => update({targetEcts: Number(e.target.value)})}
                    className="input"
                />
            </Field>
        </form>
    );
}

function StudentDetails({profile}) {
    const rows = [
        {label: 'TUM Email:', value: profile.email || '—'},
        {label: 'Degree Program:', value: profile.degreeProgram},
        {label: 'Specialization:', value: profile.specialization, highlight: true},
        {label: 'Time Commitment:', value: profile.timeCommitment},
        {label: 'Target this semester:', value: `${profile.targetEcts} ECTS / semester`},
        {label: 'Languages:', value: profile.preferredLanguage},
    ];
    return (
        <div className="space-y-3 text-xs">
            {rows.map(({label, value, highlight}, i) => (
                <div key={label}
                     className={`flex justify-between py-1.5${i < rows.length - 1 ? ' border-b border-slate-100' : ''}`}>
                    <span className="text-slate-500">{label}</span>
                    <span className={`font-semibold ${highlight ? 'text-blue-700' : 'text-slate-800'}`}>{value}</span>
                </div>
            ))}
        </div>
    );
}

function SkillsCard() {
    const {profile, updateProfile} = useAppState();
    const {skills} = profile;
    const [newSkill, setNewSkill] = useState('');

    const addSkill = (e) => {
        e.preventDefault();
        const name = newSkill.trim();
        const alreadyListed = skills.some((s) => s.name.toLowerCase() === name.toLowerCase());
        if (!name || alreadyListed) return;
        updateProfile({skills: [...skills, {name, level: 'Intermediate'}]});
        setNewSkill('');
    };
    const removeSkill = (name) => updateProfile({skills: skills.filter((s) => s.name !== name)});

    return (
        <section className="card">
            <h3 className="card-title mb-4 flex items-center justify-between">
                <span className="flex items-center gap-2">
                    <Sparkles className="size-4 text-blue-600"/>
                    Skills & Knowledge
                </span>
                <span className="text-xs font-semibold text-slate-400">{skills.length} listed</span>
            </h3>

            {skills.length > 0 ? (
                <div className="flex flex-wrap gap-2 mb-4">
                    {skills.map((skill) => (
                        <span
                            key={skill.name}
                            className="chip"
                        >
                            <span>{skill.name}</span>
                            <button
                                type="button"
                                onClick={() => removeSkill(skill.name)}
                                className="text-slate-400 hover:text-rose-500 p-0.5 rounded cursor-pointer"
                                title="Remove skill"
                            >
                                <X className="size-3"/>
                            </button>
                        </span>
                    ))}
                </div>
            ) : (
                <p className="empty-note mb-4">
                    No skills listed yet. Add your programming languages, tools, or domain knowledge below.
                </p>
            )}

            <form onSubmit={addSkill} className="flex gap-2">
                <input
                    type="text"
                    value={newSkill}
                    onChange={(e) => setNewSkill(e.target.value)}
                    placeholder="Add skill (e.g. PyTorch, Rust)..."
                    className="input flex-1"
                />
                <button
                    type="submit"
                    disabled={!newSkill.trim()}
                    className="btn btn-primary"
                >
                    Add
                </button>
            </form>
        </section>
    );
}

function AddCourseForm({completedIds, onAdd, onCancel}) {
    const {data: courses, error, loading, reload} = useAsync(() => api.listCourses(), []);
    const [courseId, setCourseId] = useState('');
    const [grade, setGrade] = useState('');

    const choices = (courses ?? []).filter((c) => !completedIds.includes(c.course_id)).sort(byCourseId);

    const submit = (e) => {
        e.preventDefault();
        const course = choices.find((c) => c.course_id === courseId);
        if (!course) return;
        onAdd({
            id: course.course_id,
            name: course.course_name,
            ects: course.ects,
            type: course.course_type,
            grade: grade.trim(),
            semester: NEW_COURSE_SEMESTER,
        });
    };

    let courseInput;
    if (loading) courseInput = <Loading label="Loading courses…"/>;
    else if (error) courseInput = <ErrorBox error={error} onRetry={reload}/>;
    else courseInput = (
            <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="input" required>
                <option value="">Choose a course…</option>
                {choices.map((c) => <option key={c.course_id}
                                            value={c.course_id}>{c.course_id} {c.course_name}</option>)}
            </select>
        );

    return (
        <form onSubmit={submit} className="mb-6 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="font-bold text-slate-800">Add Completed Course</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                    <Field label="Course">{courseInput}</Field>
                </div>
                <Field label="Grade (optional)">
                    <input type="number" min="1" max="5" step="0.1" value={grade}
                           onChange={(e) => setGrade(e.target.value)} className="input" placeholder="e.g. 1.3"/>
                </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={onCancel} className="btn-sm btn-ghost">Cancel</button>
                <button type="submit" disabled={!courseId} className="btn-sm btn-primary">Save Course</button>
            </div>
        </form>
    );
}

function CompletedCoursesCard() {
    const {profile, updateProfile} = useAppState();
    const courses = profile.completedCourses;
    const [showAddForm, setShowAddForm] = useState(false);

    const addCourse = (course) => {
        updateProfile({completedCourses: [...courses, course]});
        setShowAddForm(false);
    };
    const removeCourse = (courseId) => updateProfile({completedCourses: courses.filter((c) => c.id !== courseId)});

    return (
        <section className="card">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h3 className="card-title flex items-center gap-2">
                        <BookOpen className="size-4 text-blue-600"/>
                        Completed Courses & Grades
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">Imported from transcript or added manually to calculate
                        prerequisites.</p>
                </div>
                <button
                    type="button"
                    onClick={() => setShowAddForm(!showAddForm)}
                    className="btn-sm btn-soft self-start sm:self-auto"
                >
                    <Plus className="size-3.5"/>
                    Add Course
                </button>
            </div>

            {showAddForm && (
                <AddCourseForm
                    completedIds={courses.map((c) => c.id)}
                    onAdd={addCourse}
                    onCancel={() => setShowAddForm(false)}
                />
            )}

            <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                    <thead>
                    <tr className="border-b border-slate-200 text-slate-400 uppercase font-semibold">
                        <th className="pb-3 pl-2">Module Code</th>
                        <th className="pb-3">Course Title</th>
                        <th className="pb-3 text-center">ECTS</th>
                        <th className="pb-3 text-center">Grade</th>
                        <th className="pb-3">Semester</th>
                        <th className="pb-3 text-right pr-2">Action</th>
                    </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                    {courses.length > 0 ? (
                        courses.map((course) => (
                            <tr key={course.id} className="hover:bg-slate-50/60 transition">
                                <td className="py-3 pl-2 font-mono font-semibold">
                                    <Link to={`/courses/${course.id}`}
                                          className="text-blue-700 hover:underline">{course.id}</Link>
                                </td>
                                <td className="py-3 font-medium text-slate-800">
                                    <Link to={`/courses/${course.id}`}
                                          className="block hover:text-blue-700">{course.name}</Link>
                                    <span className="text-3xs text-slate-400 font-normal">{course.type}</span>
                                </td>
                                <td className="py-3 text-center font-bold text-slate-700">{course.ects}</td>
                                <td className="py-3 text-center">
                                        <span
                                            className={`inline-block px-2 py-0.5 rounded font-bold ${gradeBadgeClass(course.grade)}`}>
                                            {course.grade || '—'}
                                        </span>
                                </td>
                                <td className="py-3 text-slate-500">{course.semester}</td>
                                <td className="py-3 text-right pr-2">
                                    <button
                                        type="button"
                                        onClick={() => removeCourse(course.id)}
                                        className="icon-btn"
                                        title="Remove course"
                                    >
                                        <Trash2 className="size-3.5"/>
                                    </button>
                                </td>
                            </tr>
                        ))
                    ) : (
                        <tr>
                            <td colSpan="6" className="py-8 text-center text-slate-400">
                                <p className="font-medium text-slate-500 mb-1">No completed courses added yet</p>
                                <p className="text-2xs text-slate-400">
                                    Add your completed courses manually with &quot;Add Course&quot; or upload your
                                    transcript.
                                </p>
                            </td>
                        </tr>
                    )}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
