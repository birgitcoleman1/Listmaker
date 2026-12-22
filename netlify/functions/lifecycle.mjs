import {admin,data} from '../lib/shared.mjs';
export async function handler(){
 const processed=await data(admin().rpc('lifecycle_tick'));
 return {statusCode:200,body:JSON.stringify({processed})};
}
