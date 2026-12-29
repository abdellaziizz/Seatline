import ErrorState from "../../components/ErrorState.jsx";
import { ButtonLink } from "../../components/Button.jsx";
import usePageTitle from "../../hooks/usePageTitle.js";

export default function NotFoundPage() {
  usePageTitle("Page not found");
  return (
    <div className="mx-auto max-w-xl">
      <ErrorState
        icon="search_off"
        tone="neutral"
        code="404"
        title="Page not found"
        headingLevel={1}
        actions={<ButtonLink to="/">Browse events</ButtonLink>}
      >
        The page you are looking for does not exist or was moved.
      </ErrorState>
    </div>
  );
}
