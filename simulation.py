"""GIS road graph and deterministic discrete-event relief logistics engine.
Real road geometry; illustrative demand, vehicles, sites and travel speeds.
Requires Python standard library only.
"""
import json, math, heapq, pathlib
from collections import defaultdict

ROOT=pathlib.Path(__file__).resolve().parent
SPEED={"truck":25.0,"car":35.0,"motorcycle":30.0}
CAPACITY={"truck":100,"car":30,"motorcycle":10}

def distance_m(a,b):
    rad=math.pi/180
    return 6371000*math.hypot((b[1]-a[1])*rad, math.cos((a[1]+b[1])*rad/2)*(b[0]-a[0])*rad)

def lines(g):
    if not g:return []
    if g['type']=='LineString':return [g['coordinates']]
    if g['type']=='MultiLineString':return g['coordinates']
    if g['type']=='GeometryCollection':return sum((lines(x) for x in g['geometries']),[])
    return []

class RoadGraph:
    def __init__(self,path=None):
        geo=json.loads((pathlib.Path(path) if path else ROOT/'ginatilan_roads_clipped.geojson').read_text(encoding='utf-8'))
        self.features=len(geo['features']);self.nodes=[];self.edges=[];self.adj=defaultdict(list)
        lookup={}
        def node(c):
            key=(round(c[0],7),round(c[1],7))
            if key not in lookup:lookup[key]=len(self.nodes);self.nodes.append(c)
            return lookup[key]
        for f in geo['features']:
            for line in lines(f['geometry']):
                for a,b in zip(line,line[1:]):
                    u,v=node(a),node(b)
                    if u==v:continue
                    edge=len(self.edges);m=distance_m(self.nodes[u],self.nodes[v]);highway=f.get('properties',{}).get('highway','unclassified')
                    self.edges.append((u,v,m,highway));self.adj[u].append(edge);self.adj[v].append(edge)
    def shortest(self,start,end,blocked=frozenset()):
        if start<0 or start>=len(self.nodes) or end<0 or end>=len(self.nodes):raise ValueError('Invalid map point')
        dist={start:0.0};prev={};h=[(0.0,start)]
        while h:
            cost,u=heapq.heappop(h)
            if cost>dist.get(u,math.inf):continue
            if u==end:
                path=[end]
                while path[-1]!=start:path.append(prev[path[-1]])
                return {'distance_m':round(cost,2),'nodes':path[::-1]}
            for eid in self.adj[u]:
                if eid in blocked:continue
                a,b,m,_=self.edges[eid];v=b if u==a else a
                if cost+m<dist.get(v,math.inf):
                    dist[v]=cost+m;prev[v]=u;heapq.heappush(h,(dist[v],v))
        return None
    def synthetic_sites(self,start,end,blocked,count=4):
        # Fixed, deterministic sample graph nodes. No sites claimed as real facilities.
        distances={start:0.0};heap=[(0.0,start)]
        while heap:
            cost,u=heapq.heappop(heap)
            if cost>distances[u]:continue
            for eid in self.adj[u]:
                if eid in blocked:continue
                a,b,m,_=self.edges[eid];v=b if u==a else a
                if cost+m<distances.get(v,math.inf):
                    distances[v]=cost+m;heapq.heappush(heap,(cost+m,v))
        possible=sorted((d,n) for n,d in distances.items() if d>150)
        chosen=[]
        if end is not None and end in distances and end!=start:chosen.append(end)
        for frac in (0.25,0.5,0.75,0.95):
            if not possible:break
            n=possible[round((len(possible)-1)*frac)][1]
            if n not in chosen:chosen.append(n)
        return chosen[:count]

def simulate(graph,req):
    start=int(req['start']);end=req.get('end');end=int(end) if end is not None else None
    blocked={int(x) for x in req.get('blocked',[])}
    if any(x<0 or x>=len(graph.edges) for x in blocked):raise ValueError('Unknown blocked edge')
    stock=int(req.get('stock',500));demand=int(req.get('demand',800))
    fleet_count=int(req.get('fleet',2));vehicle=req.get('vehicle','truck');strategy=req.get('strategy','nearest')
    if not(0<=stock<=100000 and 0<=demand<=100000 and 1<=fleet_count<=10):raise ValueError('Stock, demand or fleet size out of range')
    if vehicle not in SPEED or strategy not in ('nearest','priority'):raise ValueError('Unknown vehicle/strategy')
    sites=graph.synthetic_sites(start,end,blocked)
    if not sites:raise ValueError('No reachable example destinations. Choose a connected origin.')
    # Deterministic illustrative demand distribution: not observed affected households.
    weights=[2,5,3,4][:len(sites)];total=sum(weights)
    needs=[demand*w//total for w in weights]
    needs[-1]+=demand-sum(needs)
    paths=[graph.shortest(start,n,blocked) for n in sites]
    destinations=[{'name':f'Example receiving point {i+1} (synthetic)','node':n,'demand':needs[i],'delivered':0,'distance_m':paths[i]['distance_m']} for i,n in enumerate(sites)]
    capacity=CAPACITY[vehicle];speed=SPEED[vehicle]
    # Events are ordered by simulation time; a vehicle can be dispatched again after returning.
    eventq=[];events=[];remaining_stock=stock
    for i in range(fleet_count):heapq.heappush(eventq,(0.0,i,'ready',-1,0))
    deliveries=0;latest=0.0;trip_count=0
    while eventq:
        tm,vehicle_id,kind,di,load=heapq.heappop(eventq)
        latest=max(latest,tm)
        if kind=='ready':
            possible=[i for i,s in enumerate(destinations) if s['delivered']<s['demand']]
            if not possible or remaining_stock<=0:continue
            if strategy=='nearest':choice=min(possible,key=lambda i:(destinations[i]['distance_m'],i))
            else:choice=max(possible,key=lambda i:(destinations[i]['demand']-destinations[i]['delivered'],-i))
            dest=destinations[choice];load=min(capacity,remaining_stock,dest['demand']-dest['delivered'])
            # Reserve demand on dispatch to avoid two trucks fulfilling the same request.
            dest['delivered']+=load;remaining_stock-=load;trip_count+=1
            travel=dest['distance_m']/1000/speed*60
            loading=4.0;unloading=3.0
            departure=tm+loading
            events.append({'minute':round(tm,2),'vehicle':vehicle_id+1,'type':'LOAD','destination':dest['name'],'quantity':load})
            events.append({'minute':round(departure,2),'vehicle':vehicle_id+1,'type':'DEPART','destination':dest['name'],'quantity':load})
            heapq.heappush(eventq,(departure+travel,vehicle_id,'arrival',choice,load))
        elif kind=='arrival':
            dest=destinations[di];travel=dest['distance_m']/1000/speed*60
            deliveries+=load
            events.append({'minute':round(tm,2),'vehicle':vehicle_id+1,'type':'ARRIVE_AND_DELIVER','destination':dest['name'],'quantity':load})
            heapq.heappush(eventq,(tm+3.0+travel,vehicle_id,'ready',-1,0))
        if trip_count>2000:raise ValueError('Scenario too large; reduce demand')
    events.sort(key=lambda e:(e['minute'],e['vehicle'],e['type']))
    return {'road_features':graph.features,'graph_vertices':len(graph.nodes),'graph_links':len(graph.edges),'blocked_links':len(blocked),'strategy':strategy,'vehicle':vehicle,'fleet':fleet_count,'stock':stock,'demand':demand,'delivered':deliveries,'unmet':demand-deliveries,'unused_stock':remaining_stock,'trips':trip_count,'makespan_min':round(max([e['minute'] for e in events if e['type']=='ARRIVE_AND_DELIVER'],default=0.0),2),'destinations':destinations,'events':events[:500],'assumptions':'All receiving points, their demand shares, loading/unloading times, fleet size, travel speeds and supplies are illustrative; not verified LGU records.'}
