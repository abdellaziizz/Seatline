import ErrorState from "../../components/ErrorState.jsx";
import usePageTitle from "../../hooks/usePageTitle.js";

// Temporary page for routes built in later phases (keeps the nav working).
export default function ComingSoon({ title, phase }) {
  usePageTitle(title);
  return (
    <div className="mx-auto max-w-xl">
      <ErrorState
        icon="construction"
        tone="neutral"
        title={title}
        headingLevel={1}
      >
        This page is built in phase {phase}.
      </ErrorState>
    </div>
  );
}
