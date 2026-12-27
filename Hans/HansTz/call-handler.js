import fs from 'fs';

function rejectOn() {
  try { return JSON.parse(fs.readFileSync('./lib/allsettings.json', 'utf8')).anticall?.anticall === true; } catch { return false; }
}

const Callupdate = async (json, sock) => {
  for (const id of json) {
    if (id.status === 'offer' && rejectOn()) {
      await sock.sendMessage(id.from, {
        text: `*_📱Auto Reject Calls Activated_* \n*_❌No Calls Allowed Now_*`,
        mentions: [id.from],
      });
      await sock.rejectCall(id.id, id.from);
    }
  }
};

export default Callupdate;
