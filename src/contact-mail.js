export async function contactMail(db, org, id, direction = "all", offset = 0) {
  const result = await db.rpc("contact_communication", {
    p_org: org,
    p_contact: id,
    p_direction: direction,
    p_offset: offset,
  });
  if (
    result.data != null ||
    (result.error && !["PGRST202", "42883"].includes(result.error.code))
  )
    return result;
  // During rollout older workspaces still have their direct contact links.
  let query = db
    .from("email_messages")
    .select("*")
    .eq("organization_id", org)
    .eq("contact_id", id);
  if (direction !== "all") query = query.eq("direction", direction);
  return query
    .order("message_at", { ascending: false })
    .order("id")
    .range(offset, offset + 199);
}
