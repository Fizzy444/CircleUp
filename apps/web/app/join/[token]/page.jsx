import Member from "../../member";
export default async function Join({ params }) {
  return <Member invite={(await params).token} />;
}
