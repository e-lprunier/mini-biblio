import { FriendsHub } from "./FriendsHub";

/** /amis : le fil ; /amis?vue=amis : inviter, chercher, gérer ses amis. */
export default async function AmisPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { vue } = await searchParams;
  return <FriendsHub initial={vue === "amis" ? "amis" : "fil"} />;
}
