/**
 * Search bar used on the home and search pages.
 * `next/form` is a normal HTML GET form (works without JavaScript) that
 * Next.js upgrades to client-side navigation: submitting goes to /search?q=...
 */
import Form from "next/form";

export default function SearchForm({ defaultValue = "" }: { defaultValue?: string }) {
  return (
    <Form action="/search" role="search" className="flex w-full gap-2">
      <label htmlFor="search-q" className="sr-only">
        Game title
      </label>
      <input
        id="search-q"
        name="q"
        type="search"
        required
        maxLength={100}
        defaultValue={defaultValue}
        placeholder="Search a game, e.g. Hollow Knight"
        className="field flex-1"
      />
      <button type="submit" className="btn-primary">
        Search
      </button>
    </Form>
  );
}
