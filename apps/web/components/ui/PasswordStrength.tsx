import { PASSWORD_RULES, passwordStrength } from "@/lib/password-rules";
import styles from "./PasswordStrength.module.css";

export function PasswordStrength({ password, id }: { password: string; id?: string }) {
  const { score, label, met } = passwordStrength(password);
  const tone = styles[label.toLowerCase()];
  return (
    <div className={[styles.wrap, tone].join(" ")} id={id}>
      <p className={styles.label} aria-live="polite">
        Password strength: {label}
      </p>
      <div className={styles.bars} aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={[styles.bar, i < score && styles.on].filter(Boolean).join(" ")} />
        ))}
      </div>
      <ul className={styles.rules}>
        {PASSWORD_RULES.map((rule) => (
          <li key={rule.id} className={[styles.rule, met[rule.id] && styles.met].filter(Boolean).join(" ")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={met[rule.id] ? "/icons/tick-circle.svg" : "/icons/record.svg"} alt="" width={14} height={14} />
            {rule.label}
            <span className="visually-hidden">{met[rule.id] ? " (met)" : " (not met)"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
