const images=import.meta.glob('../../../docs/*.png',{eager:true,import:'default'})
export const shot=name=>images['../../../docs/'+name+'.png']
