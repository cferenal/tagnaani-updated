// Only these command patterns can be routed to the server.
export const commands = [
 "sms send overdue","passwd","passwd ","user edit ","user list","render deploy status","nasa status 8000","diagnose","help","status","uptime","version","whoami","health --all","history","clear",
 "render status","render deploy","render deployments","render logs 50","render errors","render metrics","render env",
 "db status","db ping","db size","db tables","db users","db subscribers","db sessions","db integrity","db export",
 "sms status","sms logs 20","sms pending","sms failed","sms search ","sms queue","sms daily","sms scheduler","sms latency",
 "weather 9200","weather compare 9200 8000","nasa status","met status","openmeteo status","location 9200","simulate ANI 9200 Rice Drought"
];
export function parseCommand(input){
 if(typeof input!=="string"||input.length>240||/[\x00-\x1f]/.test(input)) return "";
 const cmd=input.trim().replace(/ +/g," ").toLowerCase();
 if(/^(sms logs|render logs) ([1-9]\d?|100)$/.test(cmd)) return cmd;
 if(/^(passwd|user edit) [a-z0-9][a-z0-9_.-]{1,39}$/.test(cmd)||/^nasa status [0-9]{4}$/.test(cmd)) return cmd;
 if(/^sms retry [a-f0-9]{8}-[a-f0-9]$/.test(cmd)) return cmd;
 if(/^sms search (?:09\d{9}|\+?639\d{9})$/.test(cmd)) return cmd;
 if(/^(location|weather|weather compare \d{4}) \d{4}$/.test(cmd)) return cmd;
 if(/^simulate ani [\p{L}\d ,.|'/-]+$/u.test(cmd)) return cmd;
 return commands.includes(cmd)?cmd:"";
}
