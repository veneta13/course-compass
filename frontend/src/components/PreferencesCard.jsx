import {useAppState} from '../state/AppState';
import {Link} from '../lib/router';
import {plural} from '../lib/format';
import {Field} from './ui';

const WEEKLY_HOUR_LIMITS = [20, 30, 35, 40];

export default function PreferencesCard() {
    const {profile, updateProfile} = useAppState();
    const commitmentCount = profile.commitments.length;

    return (
        <section className="card">
            <h2 className="section-title">Your semester</h2>
            <p className="text-sm text-slate-500 mt-0.5 mb-4">We use these as hard limits when ranking courses.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Target ECTS">
                    <input
                        type="number"
                        min="1"
                        max="45"
                        value={profile.targetEcts}
                        onChange={(e) => updateProfile({targetEcts: Math.max(1, Number(e.target.value) || 0)})}
                        className="input"
                    />
                </Field>
                <Field label="Hours per week for study">
                    <select
                        value={profile.maxHoursPerWeek || ''}
                        onChange={(e) => updateProfile({maxHoursPerWeek: e.target.value ? Number(e.target.value) : null})}
                        className="input"
                    >
                        <option value="">No limit</option>
                        {WEEKLY_HOUR_LIMITS.map((hours) => <option key={hours} value={hours}>Up to {hours} h</option>)}
                    </select>
                </Field>
                <Field label="Language">
                    <select
                        value={profile.languagePref}
                        onChange={(e) => updateProfile({languagePref: e.target.value})}
                        className="input"
                    >
                        <option value="any">English or German</option>
                        <option value="english">English only</option>
                    </select>
                </Field>
            </div>
            <p className="text-xs text-slate-500 mt-4">
                Have a job, sports or other fixed weekly slots?{' '}
                <Link to="/plan" className="link">
                    {commitmentCount
                        ? `${commitmentCount} ${plural(commitmentCount, 'commitment')} in your calendar`
                        : 'Add them to your calendar'}
                </Link>{' '}
                and we will avoid courses that clash.
            </p>
        </section>
    );
}
