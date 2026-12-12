// Create Contacts explicitly before testing POS credit. This replaces the old checkout-time creation.
module.exports = async function({invoke,q}, name, phone) {
    if (!/^\d{10,15}$/.test(phone)) throw Error('Synthetic contact phone required');
    const existing = q(`SELECT p.party_id FROM party p JOIN party_contact_mech pcm ON pcm.party_id=p.party_id JOIN telecom_number t ON t.contact_mech_id=pcm.contact_mech_id WHERE p.owner_party_id='POS_QA_A' AND t.contact_number='${phone}'`)[0];
    if (existing) return existing.party_id;
    const created = await invoke('contact',{partyTypeEnumId:'PtyPerson',firstName:name,contactNumber:phone});
    const id = created.partyId || created.result?.partyId;
    if (!id) throw Error('Synthetic Contacts creation failed: '+JSON.stringify(created));
    return id;
};
