/* Trippers Coffee - Admin Reports Center: summaries, detailed reports, and forecasts.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";
  const A=()=>window.TrippersAdmin,C=()=>window.TrippersConfig,U=()=>window.TrippersUI;
  const META={
    overview:["Reports Overview","A quick read on sales, customers, and website activity."],
    funnel:["Conversion Funnel","Follow anonymous website visitors through product interest and paid, completed orders."],
    traffic:["Website Traffic","How many people visited your website, and which pages they viewed."],
    sales:["Sales Reports","Paid sales from orders marked Delivered or Completed."],
    products:["Product Reports","See which products get attention and which ones sell."],
    customers:["Customer Reports","Aggregated customer registration and activity. Personal contact information is not shown."],
    orders:["Orders Reports","Order volume and fulfillment using the statuses already in your store."],
    inventory:["Inventory Reports","Current stock and recorded additions, deductions, and adjustments."],
    payments:["Payment Reports","Payment records grouped by verified payment status and method."],
    cashier:["Staff Activity","Transactions recorded by administrators and staff records."],
    attendance:["Attendance","Staff attendance records for the selected dates."]
  };
  const RANGE_LABELS={today:"Today",yesterday:"Yesterday",last7:"Last 7 days",last30:"Last 30 days","this-week":"This week","this-month":"This month","last-month":"Last month","this-year":"This year",custom:"Custom dates"};
  const HORIZON_LABELS={7:"Next 7 days",14:"Next 14 days",30:"Next 30 days",90:"Next 3 months"};
  const SERIES_COUNT=12;
  const seriesClass=(index)=>`reports-series-${index%SERIES_COUNT}`;
  const MONTHS=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const EMPTY='<div class="reports-empty">No records in this period.</div>';
  let view="descriptive",detailed=false,type="overview",range="last30",horizon=30,report=null;
  let requestSequence=0,activeRequestController=null;

  window.TrippersPage.start({portal:"admin",page:"reports",title:"Reports & Analytics",init:()=>{
    const params=new URLSearchParams(location.search),from=params.get("from"),to=params.get("to");
    const requestedType=params.get("type"),requestedView=params.get("view");
    horizon=Number(params.get("horizon"))||30;if(!HORIZON_LABELS[horizon])horizon=30;
    view=requestedView==="predictive"||requestedType==="forecast"?"predictive":"descriptive";
    detailed=view==="descriptive"&&!!requestedType&&!!META[requestedType];
    type=detailed?requestedType:"overview";
    range=params.get("range")||"last30";

    document.querySelectorAll("#reports-view-switch [data-view]").forEach(button=>button.addEventListener("click",()=>{
      view=button.dataset.view;detailed=false;applyChrome();loadView();
    }));
    document.querySelectorAll("#reports-nav [data-report]").forEach(button=>button.addEventListener("click",()=>{
      view="descriptive";detailed=true;type=META[button.dataset.report]?button.dataset.report:"overview";applyChrome();loadView();
    }));
    document.querySelector("#reports-summary")?.addEventListener("click",()=>{view="descriptive";detailed=false;applyChrome();loadView();});
    document.querySelector("#reports-details-toggle")?.addEventListener("click",()=>{view="descriptive";detailed=true;applyChrome();loadView();});
    const select=document.querySelector("#report-range");
    select?.addEventListener("change",()=>{range=select.value;document.querySelectorAll(".custom-date").forEach(item=>item.hidden=range!=="custom");setReportActions(false);});
    document.querySelectorAll("#report-from, #report-to").forEach(input=>input.addEventListener("change",()=>setReportActions(false)));
    document.querySelector("#report-apply")?.addEventListener("click",loadView);
    const forecastSelect=document.querySelector("#forecast-range");
    forecastSelect?.addEventListener("change",()=>{horizon=Number(forecastSelect.value)||30;A().text("#forecast-period",HORIZON_LABELS[horizon]);setReportActions(false);});
    document.querySelector("#forecast-apply")?.addEventListener("click",loadView);
    document.querySelector("#order-status")?.addEventListener("change",()=>{if(view==="descriptive"&&detailed&&type==="orders")loadView();});
    document.querySelector("#export-report")?.addEventListener("click",exportReport);document.querySelector("#print-report")?.addEventListener("click",printReport);
    if(select)select.value=range;if(forecastSelect)forecastSelect.value=String(horizon);
    if(from&&to){range="custom";if(select)select.value="custom";const fromInput=document.querySelector("#report-from"),toInput=document.querySelector("#report-to");if(fromInput)fromInput.value=from;if(toInput)toInput.value=to;}
    document.querySelectorAll(".custom-date").forEach(item=>item.hidden=range!=="custom");
    applyChrome();loadView();
  }}).catch(error=>{
    const content=document.querySelector("#report-content");
    if(content)content.innerHTML=`<div class="reports-unavailable">${C().escape(safeError(error))}</div>`;
    U()?.toast(safeError(error),"error");
  });

  function applyChrome(){
    const descriptive=view==="descriptive";
    document.querySelectorAll("#reports-view-switch [data-view]").forEach(button=>{
      const active=button.dataset.view===view;button.classList.toggle("active",active);button.setAttribute("aria-pressed",String(active));
    });
    document.querySelector("#reports-nav").hidden=!(descriptive&&detailed);
    document.querySelector("#descriptive-filter").hidden=!descriptive;
    document.querySelector("#predictive-filter").hidden=descriptive;
    document.querySelector("#reports-details-toggle").hidden=!descriptive||detailed;
    document.querySelectorAll(".orders-filter").forEach(item=>item.hidden=!(descriptive&&detailed&&type==="orders"));
    document.querySelector("#reports-summary")?.classList.toggle("active",descriptive&&!detailed);
    document.querySelectorAll("#reports-nav [data-report]").forEach(item=>{
      const active=descriptive&&detailed&&item.dataset.report===type;item.classList.toggle("active",active);
      if(active)item.setAttribute("aria-current","page");else item.removeAttribute("aria-current");
    });
    A().text("#report-title",descriptive?(detailed?META[type][0]:"Shop summary"):"Sales forecast");
    A().text("#report-period",descriptive?(RANGE_LABELS[range]||"Custom date"):HORIZON_LABELS[horizon]);
    A().text("#forecast-period",HORIZON_LABELS[horizon]);
    A().text("#report-explain",descriptive?(detailed?META[type][1]:"A plain-language reading of your real shop records. Browse reports to see a specific area."):"Estimates only. Built from your own past paid sales, never sample values.");
    A().html("#reports-rules",descriptive
      ?'<i class="bi bi-info-circle"></i> Revenue includes only paid orders marked Delivered or Completed. Visitor counts use a first-party random browser ID; no passwords, payment credentials, or customer contact details are tracked.'
      :'<i class="bi bi-info-circle"></i> Predictions use only your recorded paid sales and current stock. They are estimates, not promises, and no accuracy score is shown.');
  }

  function beginRequest(message){
    const thisRequest=++requestSequence;
    activeRequestController?.abort();
    setReportActions(false);
    const controller=new AbortController();activeRequestController=controller;
    const timeout=window.setTimeout(()=>controller.abort(),15000);
    A().html("#report-content",`<div class="reports-loading"><span class="spinner-border spinner-border-sm"></span> ${C().escape(message||"Loading real store data…")}</div>`);
    return {thisRequest,controller,timeout};
  }
  function finishRequest(controller,timeout){window.clearTimeout(timeout);if(activeRequestController===controller)activeRequestController=null;}
  function stale(thisRequest){return thisRequest!==requestSequence;}
  function safeError(error){
    if(error?.name==="AbortError")return "The request took longer than 15 seconds. Check the server connection and try again.";
    const raw=String(error?.message||"");
    if(/database request|database is unavailable|connection and schema|sqlstate/i.test(raw))return "Reports are temporarily unavailable because the stored records could not be read. The problem has been logged. Try again shortly.";
    return raw||"Could not load this report.";
  }
  function setReportActions(enabled){
    ["#print-report","#export-report"].forEach(selector=>{
      const button=document.querySelector(selector);
      if(button)button.disabled=!enabled;
    });
  }
  function showRangeError(message){
    setReportActions(false);
    A().html("#report-content",`<div class="reports-unavailable">${C().escape(message)}</div>`);
    U().toast(message,"error");
  }
  function handleError(error){
    const message=safeError(error);
    setReportActions(false);
    A().html("#report-content",`<div class="reports-unavailable">${C().escape(message)}</div>`);U().toast(message,"error");
  }
  function requestParams(){const from=document.querySelector("#report-from")?.value||"",to=document.querySelector("#report-to")?.value||"";return {range,from:range==="custom"?from:"",to:range==="custom"?to:""};}

  async function loadView(){
    if(view==="descriptive"&&range==="custom"){
      const {from,to}=requestParams();
      if(!from||!to){showRangeError("Choose both start and end dates before updating the report.");return;}
      if(from>to){showRangeError("The start date must be before or the same as the end date.");return;}
    }
    if(view==="predictive")return loadForecast();
    if(!detailed)return loadSummary();
    return loadDetailed();
  }
  async function loadDetailed(){
    const {thisRequest,controller,timeout}=beginRequest("Loading real store data…");
    report=null;
    try{
      const params=requestParams();
      report=await window.TrippersAPI.getReports({...params,type,status:type==="orders"?(document.querySelector("#order-status")?.value||""):""},{signal:controller.signal});
      if(stale(thisRequest))return;
      if(!report||typeof report!=="object"||!report.summary)throw new Error("The server returned an incomplete report. Refresh the page and try again.");
      A().text("#report-period",`${day(report.from)} – ${day(report.to)}`);
      applyExplanation();render();
    }catch(error){if(!stale(thisRequest))handleError(error);}
    finally{finishRequest(controller,timeout);}
  }
  function applyExplanation(){A().text("#report-explain",detailed?META[type][1]:"A plain-language reading of your real shop records.");}

  async function loadSummary(){
    const {thisRequest,controller,timeout}=beginRequest("Putting your shop snapshot together…");
    report=null;
    try{
      const params=requestParams();
      const get=(nextType)=>window.TrippersAPI.getReports({...params,type:nextType},{signal:controller.signal});
      const types=["overview","sales","products","inventory","customers","orders"];
      const results=await Promise.allSettled(types.map((nextType)=>get(nextType)));
      if(stale(thisRequest))return;
      const fetched=[],failed=[];
      results.forEach((result,index)=>{
        if(result.status==="fulfilled")fetched.push(result.value);
        else{
          if(result.reason?.name==="AbortError")throw result.reason;
          failed.push(types[index]);fetched.push(null);
        }
      });
      if(stale(thisRequest))return;
      const [overview,sales,products,inventory,customers,orders]=fetched;
      if(!overview)throw new Error("Reports are temporarily unavailable.");
      const s=overview.summary||{},productRows=products?.rows||[],inventoryRows=inventory?.rows||[];
      const sellers=productRows.filter(row=>Number(row.quantitySold)>0).sort((a,b)=>Number(b.quantitySold)-Number(a.quantitySold));
      const lowRows=inventoryRows.filter(row=>Number(row.stock)<=Number(row.threshold));
      report={
        label:"Friendly summary",viewLabel:"Descriptive view — actual data",type:"descriptive-summary",from:overview.from,to:overview.to,range,
        summary:{...s,bestSeller:sellers[0]?.name||"None yet",bestSellerUnits:sellers[0]?.quantitySold||0,lowStockCount:lowRows.length,newCustomers:customers.summary?.newCustomers??s.newCustomers,placedOrders:customers.summary?.placedOrders??0,activeCustomers:customers.summary?.activeCustomers??0,totalCustomers:customers.summary?.totalCustomers??0},
        previous:overview.previous||{revenue:0,orders:0},
        rows:productRows,series:sales?.series||[],charts:overview.charts||{},breakdowns:{products:sellers,inventory:lowRows},notes:[],
        partialWarning:failed.length?`Some sections could not be read (${failed.join(", ")}). The remaining figures still come from recorded data.`:""
      };
      A().text("#report-period",`${day(report.from)} – ${day(report.to)}`);
      applyExplanation();renderSummary({overview,sales:sales||{},products:products||{},inventory:inventory||{},customers:customers||{},orders:orders||{}});
    }catch(error){if(!stale(thisRequest))handleError(error);}
    finally{finishRequest(controller,timeout);}
  }

  async function loadForecast(){
    const {thisRequest,controller,timeout}=beginRequest("Estimating from your past sales…");
    report=null;
    try{
      const data=await window.TrippersAPI.getForecast({horizon},{signal:controller.signal});
      if(stale(thisRequest))return;
      if(!data||!data.summary)throw new Error("The forecast service returned an incomplete response.");
      const title=horizon===30?"Possible revenue and orders next month":`Possible revenue and orders — ${data.horizonLabel}`;
      report={...data,label:title,viewLabel:"Predictive view — estimated data",notes:[]};
      A().text("#report-period",`${day(data.from)} – ${day(data.to)}`);
      A().text("#report-explain","Estimates only. Based on your own paid sales and current stock.");
      renderForecast();
    }catch(error){if(!stale(thisRequest))handleError(error);}
    finally{finishRequest(controller,timeout);}
  }

  const money=(n)=>C().money(Number(n)||0),chartMoney=(n)=>C().moneyDecimal(Number(n)||0),num=(n)=>Number(n||0).toLocaleString("en-PH"),pct=(n)=>`${Number(n||0).toFixed(1)}%`,day=(v)=>String(v||"").slice(0,10);
  const shortStatus=(s)=>({New:"New",Confirmed:"Conf","Ready for Pickup":"Ready","Out for Delivery":"Out",Delivered:"Deliv",Completed:"Compl",Cancelled:"Canc"}[s]||String(s||"").slice(0,5));
  const val=(n)=>{const value=Number(n);return Number.isFinite(value)?value:0;};
  const sum=(rows,key)=>(rows||[]).reduce((total,row)=>total+val(row?.[key]),0);
  const stat=(label,value,hint,icon)=>`<article class="reports-stat"><div class="reports-stat-label"><span>${C().escape(label)}</span><i class="bi bi-${icon}" aria-hidden="true"></i></div><strong>${C().escape(String(value??"—"))}</strong><small>${C().escape(hint)}</small></article>`;
  function stats(items){return `<div class="reports-grid">${items.map((v)=>stat(...v)).join("")}</div>`;}
  function panel(title,subtitle,body,full=false){return `<section class="reports-panel ${full?"reports-panel-full":""}"><h2>${C().escape(title)}</h2><p>${C().escape(subtitle||"")}</p>${body}</section>`;}
  function friendlyPanel(title,subtitle,body,note,full=false){return panel(title,subtitle,`${body}<p class="reports-friendly-note"><i class="bi bi-chat-square-text"></i>${C().escape(note)}</p>`,full);}
  function table(rows,columns){if(!rows?.length)return EMPTY;return `<div class="reports-table-wrap"><table class="reports-table"><thead><tr>${columns.map(col=>`<th>${C().escape(col.label)}</th>`).join("")}</tr></thead><tbody>${rows.map(row=>`<tr>${columns.map(col=>`<td>${col.render?col.render(row[col.key],row):C().escape(format(row[col.key],col.key))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;}
  function format(value,key){if(value===null||value===undefined||value==="")return "—";if(["revenue","amount","stock_value","averageOrder","average","paidAmount"].includes(key))return money(value);if(["views","visits","visitors","events","uniqueVisitors","addedToCart","quantitySold","quantity","count","orders","customers","stock","threshold","dropOff","movements","successful","pending","failed","refunded","totalPayments","recentUnits","priorUnits","expectedUnits","demandUnits"].includes(key))return num(value);return String(value);}
  function changeNote(label,current,previous,formatter){const c=val(current),p=val(previous),diff=c-p;if(p<=0)return c>0?`${label}: ${formatter(c)} was recorded in this period.`:`No ${label.toLowerCase()} were recorded in this period or the one before.`;if(diff>0)return `${label} increased by ${formatter(diff)} compared with the period before.`;if(diff<0)return `${label} decreased by ${formatter(Math.abs(diff))} compared with the period before.`;return `${label} stayed about the same as the period before.`;}
  function recommendationCards(items){if(!items?.length)return "";return `<section class="reports-panel reports-panel-full"><h2>Helpful next steps</h2><p>Small actions based on the numbers above.</p><div class="reports-recommendations">${items.map((text)=>`<div class="reports-recommendation"><i class="bi bi-lightbulb"></i><span>${C().escape(text)}</span></div>`).join("")}</div></section>`;}
  function methodPanel(points){return `<ul class="reports-method-list">${(points||[]).map((point)=>`<li>${C().escape(point)}</li>`).join("")}</ul>`;}

  function prettyLabel(label){
    const text=String(label||"");
    let match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if(match)return `${MONTHS[Number(match[2])-1]||match[2]} ${Number(match[3])}`;
    match=/^(\d{4})-(\d{2})$/.exec(text);
    if(match)return `${MONTHS[Number(match[2])-1]||match[2]} ${match[1]}`;
    return text;
  }
  function weekKey(label){
    const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(label||""));
    if(!match)return String(label||"");
    const date=new Date(Number(match[1]),Number(match[2])-1,Number(match[3]));
    date.setDate(date.getDate()-((date.getDay()+6)%7));
    const month=String(date.getMonth()+1).padStart(2,"0"),dayNumber=String(date.getDate()).padStart(2,"0");
    return `${date.getFullYear()}-${month}-${dayNumber}`;
  }
  function intervalSeries(series,key){
    const rows=(series||[]).map(row=>({label:String(row?.label||""),value:val(row?.[key])})).filter(row=>row.value>0);
    if(!rows.length)return [];
    if(rows.every(row=>/^\d{4}-\d{2}$/.test(row.label)))return rows.map(row=>({label:prettyLabel(row.label),value:row.value}));
    if(rows.length>18){
      const weeks=new Map();
      rows.forEach(row=>{const keyValue=weekKey(row.label);weeks.set(keyValue,(weeks.get(keyValue)||0)+row.value);});
      return [...weeks].map(([label,value])=>({label:`Week of ${prettyLabel(label)}`,value}));
    }
    return rows.map(row=>({label:prettyLabel(row.label),value:row.value}));
  }
  function cleanEntries(entries){
    return (entries||[]).map((entry)=>({label:String(entry?.label??""),value:val(entry?.value),raw:entry?.raw??entry?.value})).filter((entry)=>entry.value>0);
  }
  function donut(entries,options={}){
    const items=cleanEntries(entries);
    if(!items.length)return EMPTY;
    const total=items.reduce((sumTotal,item)=>sumTotal+item.value,0);
    if(!total)return EMPTY;
    const centerValue=options.center===undefined?total:val(options.center);
    const centerText=(options.centerFormat||num)(centerValue);
    const rounded=items.length<=8;
    const cap=rounded?"round":"butt";
    let offset=0;
    const segments=items.map((item,index)=>{
      const length=item.value/total*100;
      const gap=rounded?Math.min(8,length*.55):Math.min(.8,length*.18);
      const visible=Math.max(length-gap,.25);
      const dash=`${visible.toFixed(3)} ${(100-visible).toFixed(3)}`;
      const dashOffset=(-offset).toFixed(3);
      offset+=length;
      const exact=(options.format||num)(item.raw);
      const title=`${item.label}: ${exact} (${pct(item.value/total*100)})`;
      return `<circle class="reports-donut-segment ${seriesClass(index)}" cx="50" cy="50" r="38" pathLength="100" fill="none" stroke-width="16" stroke-linecap="${cap}" stroke-dasharray="${dash}" stroke-dashoffset="${dashOffset}" style="--dash:${dash};animation-delay:${Math.min(index*65,650)}ms"><title>${C().escape(title)}</title></circle>`;
    }).join("");
    const legend=items.map((item,index)=>{
      const exact=(options.format||num)(item.raw),percent=pct(item.value/total*100);
      return `<li title="${C().escape(`${item.label}: ${exact} (${percent})`)}"><i class="${seriesClass(index)}"></i><span>${C().escape(item.label)}</span><strong>${percent}<small>${C().escape(exact)}</small></strong></li>`;
    }).join("");
    const hint=options.hint||"Center shows the total. Hover a slice for the exact value.";
    return `<div class="reports-donut-layout"><div class="reports-donut" role="img" aria-label="${C().escape(options.label||"Distribution")}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="reports-donut-track" cx="50" cy="50" r="38" pathLength="100" fill="none" stroke-width="16"></circle>${segments}</svg><div class="reports-donut-center"><strong>${C().escape(centerText)}</strong><span>${C().escape(options.centerLabel||"Total")}</span></div></div><ul class="reports-legend">${legend}</ul></div><p class="reports-chart-hint"><i class="bi bi-info-circle"></i>${C().escape(hint)}</p>`;
  }
  function radialStats(items,options={}){
    const list=(items||[]).map((item)=>({label:String(item?.label??""),value:val(item?.value),total:val(item?.total),raw:item?.raw??item?.value,caption:item?.caption||""})).filter((item)=>item.value>0);
    if(!list.length)return EMPTY;
    return `<div class="reports-radial-grid">${list.map((item,index)=>{
      const ratio=item.total>0?Math.min(100,item.value/item.total*100):0;
      const dash=`${ratio.toFixed(3)} ${(100-ratio).toFixed(3)}`;
      const exact=(options.format||num)(item.raw);
      const caption=options.caption?options.caption(item,ratio):(item.caption||`${pct(ratio)} of ${options.totalLabel||"total"}`);
      const title=`${item.label}: ${exact} (${caption})`;
      return `<article class="reports-radial-item"><div class="reports-radial" role="img" aria-label="${C().escape(title)}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="reports-donut-track" cx="50" cy="50" r="38" pathLength="100" fill="none" stroke-width="14"></circle><circle class="reports-donut-segment ${seriesClass(index)}" cx="50" cy="50" r="38" pathLength="100" fill="none" stroke-width="14" stroke-linecap="round" stroke-dasharray="${dash}" style="--dash:${dash};animation-delay:${Math.min(index*70,560)}ms"><title>${C().escape(title)}</title></circle></svg><div class="reports-radial-center"><strong>${C().escape(exact)}</strong></div></div><div class="reports-radial-copy"><span>${C().escape(item.label)}</span><small>${C().escape(caption)}</small></div></article>`;
    }).join("")}</div><p class="reports-chart-hint"><i class="bi bi-info-circle"></i>${C().escape(options.hint||"Each ring is measured on its own. The number in the middle is the value for that row.")}</p>`;
  }
  function funnelPanel(rows){
    const subtitle="Follow the journey from left to right. Each ring shows how many visitors reached that step compared with the step before it, so the stages are not independent slices of one whole.";
    if(!rows?.length)return panel("Customer journey",subtitle,EMPTY,true);
    const rings=rows.map((row,index)=>{
      const current=val(row.uniqueVisitors),previous=index?val(rows[index-1].uniqueVisitors):current;
      return {label:`${index+1}. ${String(row.stage||"Stage")}`,value:current,total:previous,raw:current,caption:index?`${pct(row.conversion)} from the step before · ${num(row.dropOff)} dropped off`:`Starting point · ${num(row.events)} events`};
    });
    const detail=rows.map((row)=>({stage:row.stage,events:row.events,visitors:row.uniqueVisitors,conversion:row.conversion,dropOff:row.dropOff}));
    return panel("Customer journey",subtitle,radialStats(rings,{format:num,caption:(item)=>item.caption}),true)+
      panel("Journey detail","Sequential unique visitors, raw events, and drop-off counts.",table(detail,[{key:"stage",label:"Stage"},{key:"events",label:"Raw events"},{key:"visitors",label:"Unique visitors"},{key:"conversion",label:"From prior",render:pct},{key:"dropOff",label:"Drop-off"}]),true)+
      panel("How to read this","Raw event totals and unique visitors are shown separately. Stage conversion = current stage unique visitors ÷ previous stage unique visitors. Drop-off = previous stage minus current stage. Customers may log in before adding to cart because the store requires sign-in for cart actions.","");
  }

  function renderSummary(data){
    const s=report.summary||{},sales=data.sales||{},overview=data.overview||{},products=data.products||{},inventory=data.inventory||{},customers=data.customers||{};
    const sellers=(products.rows||[]).filter(row=>Number(row.quantitySold)>0).sort((a,b)=>Number(b.quantitySold)-Number(a.quantitySold));
    const lowRows=(inventory.rows||[]).filter(row=>Number(row.stock)<=Number(row.threshold));
    const statusEntries=(overview.charts?.orderStatus||[]).map((row)=>({label:String(row.status||"Unknown"),value:val(row.count)}));
    const topStatus=statusEntries.slice().sort((a,b)=>b.value-a.value)[0];
    const customerRings=[
      {label:"New customers",value:val(s.newCustomers),total:val(s.totalCustomers),caption:`${num(s.newCustomers)} joined`},
      {label:"Placed an order",value:val(s.placedOrders),total:val(s.totalCustomers),caption:`${num(s.placedOrders)} customers`},
      {label:"Logged in",value:val(s.activeCustomers),total:val(s.totalCustomers),caption:`${num(s.activeCustomers)} customers`}
    ];
    const shopping=[
      {label:"Viewed products",value:val(s.productViews)},
      {label:"Added to cart",value:val(s.cartAdds)},
      {label:"Completed purchases",value:val(s.trackedPurchases)}
    ];
    const notes=[
      changeNote("Money earned",s.revenue,report.previous?.revenue,money),
      `${val(s.completedOrders)} orders were delivered or completed in this period.`,
      `${val(s.newCustomers)} new customers joined the shop.`,
      `${val(s.visitors)} unique visitors came to the website.`,
      sellers.length?`${sellers[0].name} sold the most at ${num(sellers[0].quantitySold)} units.`:'No paid product sales were recorded yet.',
      lowRows.length?`${lowRows.length} products need your attention because their stock is low or gone.`:'All products have healthy stock right now.'
    ];
    report.notes=notes;
    const warning=report.partialWarning?`<p class="reports-data-badge estimate"><i class="bi bi-exclamation-triangle"></i>${C().escape(report.partialWarning)}</p>`:"";
    const html=warning+'<p class="reports-data-badge"><i class="bi bi-check-circle-fill"></i> Actual data from your store</p>'+
      '<p class="reports-summary-lead">These numbers come from orders, customers, products, stock, and website activity already recorded in your shop.</p>'+
      stats([
        ["Money earned",money(s.revenue),"Paid completed orders","currency-exchange"],
        ["Orders completed",num(s.completedOrders),"Delivered or completed","check2-circle"],
        ["New customers",num(s.newCustomers),"Joined in this period","person-plus"],
        ["Website visitors",num(s.visitors),"Unique visitors","globe2"],
        ["Best-selling product",s.bestSeller||"None yet",`${num(s.bestSellerUnits)} units sold`,"trophy"],
        ["Products needing attention",num(lowRows.length),"Low or zero stock","exclamation-triangle"]
      ])+
      `<div class="reports-panels-2">${friendlyPanel("Sales performance","Paid sales grouped by the dates in this period.",donut(intervalSeries(sales.series,"revenue"),{label:"Sales performance distribution",center:s.revenue,centerLabel:"Total earned",centerFormat:chartMoney,format:chartMoney}),notes[0])}${friendlyPanel("Order performance","All orders by the status they have right now.",donut(statusEntries,{label:"Order status distribution",center:s.totalOrders,centerLabel:"Total orders"}),topStatus&&topStatus.value>0?`Most orders are currently ${topStatus.label} (${num(topStatus.value)}).`:'No orders were created in this period.')}</div>`+
      `<div class="reports-panels-2">${friendlyPanel("Customer activity","A simple look at customers in this period.",radialStats(customerRings,{format:num,totalLabel:"registered customers"}),notes[2])}${friendlyPanel("Website shopping activity","Unique visitors who looked, added to cart, and bought.",donut(shopping,{label:"Shopping activity distribution",center:s.visitors,centerLabel:"Unique visitors"}),`${num(s.productViews)} visitors viewed products and ${num(s.cartAdds)} added one to the cart.`)}</div>`+
      friendlyPanel("Best-selling products","Units sold from paid completed orders.",table(sellers.slice(0,5),[{key:"name",label:"Product"},{key:"category",label:"Category"},{key:"quantitySold",label:"Units sold"},{key:"revenue",label:"Revenue"}]),notes[4],true)+
      friendlyPanel("Low-stock products","Current stock that deserves a quick check.",table(lowRows,[{key:"name",label:"Product"},{key:"stock",label:"Now"},{key:"threshold",label:"Low at"}]),notes[5],true)+
      recommendationCards(lowRows.length?[`Check stock for ${lowRows.length} product${lowRows.length===1?"":"s"} that are low or empty.`,sellers.length?`Keep ${sellers[0].name} available; it is your strongest seller right now.`:'Once paid sales are recorded, this area will highlight your strongest sellers.']:['Your stock looks healthy for now. Keep reviewing as new orders arrive.']);
    A().html("#report-content",html);setReportActions(true);
  }

  function renderForecast(){
    const s=report.summary||{},enough=!!s.enoughData,h=report.horizonLabel||HORIZON_LABELS[horizon];
    const sellMore=report.breakdowns?.sellMore||[],sellLess=report.breakdowns?.sellLess||[],restock=report.breakdowns?.restock||[],demand=report.breakdowns?.demand||[],productRevenue=report.charts?.productRevenue||[];
    const demandEntries=demand.filter((row)=>Number(row.expectedUnits)>0).map((row)=>({label:row.name,value:Number(row.expectedUnits)}));
    const nextMonth=horizon===30;
    const notes=[
      enough?`Your revenue could ${val(report.summary.recentRevenue)>val(report.summary.priorRevenue)?"increase":val(report.summary.recentRevenue)<val(report.summary.priorRevenue)?"decrease":"stay about the same"} in ${h.toLowerCase()} if recent sales patterns continue. This is an estimate, not a promise.`:'More paid completed sales are needed before we can estimate revenue.',
      enough?`About ${num(s.orders)} paid orders may be completed in ${h.toLowerCase()} if the recent pace continues.`:'More paid completed sales are needed before we can estimate orders.',
      sellMore.length?`${sellMore[0].name} has been selling faster than before. Consider keeping enough stock ready.`:'No product is clearly selling faster yet. More sales history makes this easier to see.',
      sellLess.length?`${sellLess[0].name} sold less than before. Check whether customers still want it before ordering more.`:'No product is clearly slowing down yet. More sales history makes this easier to see.',
      restock.length?`${restock.length} product${restock.length===1?"":"s"} may need a stock check based on current stock and recent sales.`:'No product looks likely to run out in this period.',
      enough?`Your recent sales suggest about ${num(s.demandUnits)} units may be needed across these products.`:'More paid sales records are needed before we can estimate stock demand.'
    ];
    report.notes=notes;
    const html='<p class="reports-data-badge estimate"><i class="bi bi-stars"></i> Estimated data — based on your past sales</p>'+
      `<p class="reports-summary-lead">These are careful estimates for ${C().escape(h.toLowerCase())}. They use your own paid completed orders and current stock, not sample numbers.</p>`+
      stats([
        [nextMonth?"Possible revenue next month":`Possible revenue (${h})`,enough?money(s.revenue):"Need more sales","Estimated from paid sales","currency-exchange"],
        [nextMonth?"Possible orders next month":`Possible orders (${h})`,enough?num(s.orders):"Need more sales","Estimated from paid sales","receipt"],
        ["Products that may sell more",enough?num(s.sellMoreCount):"—","Compared with earlier sales","arrow-up-right"],
        ["Products that may need restocking",num(s.restockCount),"Based on stock and sales pace","box-seam"]
      ])+
      friendlyPanel(nextMonth?"Possible Revenue Next Month":`Possible Revenue — ${h}`,"A planning estimate from your own sales history.",enough?`<div class="reports-forecast-hero"><article><span>Estimated revenue</span><strong>${money(s.revenue)}</strong></article><article><span>Estimated paid orders</span><strong>${num(s.orders)}</strong></article><article><span>Estimated average order</span><strong>${money(s.averageOrder)}</strong></article></div>`:'<div class="reports-empty-note">More paid completed sales are needed before we can estimate revenue.</div>',notes[0],true)+
      friendlyPanel("Future Sales Performance","Estimated revenue share by product, before tax and delivery.",donut(productRevenue,{label:"Estimated product revenue share",center:s.revenue,centerLabel:"Estimated total",centerFormat:chartMoney,format:chartMoney,hint:"Estimated from the share of recent paid product sales."}),enough?`About ${num(s.demandUnits)} units of recent best-sellers are included in this estimate. ${notes[1]}`:'More paid completed sales are needed before product-level future sales can be estimated.',true)+
      friendlyPanel("Estimated sales by period","Estimated revenue grouped by the chosen forecast window. This is not a daily promise.",donut(intervalSeries(report.series||[],"revenue"),{label:"Estimated revenue by period",center:s.revenue,centerLabel:"Estimated total",centerFormat:chartMoney,format:chartMoney,hint:"Each slice is an estimate from the average daily sales pace."}),notes[1],true)+
      `<div class="reports-panels-2">${friendlyPanel("Products That May Sell More","Recent paid sales compared with earlier paid sales.",table(sellMore,[{key:"name",label:"Product"},{key:"priorUnits",label:"Earlier"},{key:"recentUnits",label:"Recently"},{key:"changeUnits",label:"Change",render:(v)=>`${v>0?"+":""}${num(v)} units`}]),notes[2])}${friendlyPanel("Products That May Sell Less","Products with fewer paid units sold than before.",table(sellLess,[{key:"name",label:"Product"},{key:"priorUnits",label:"Earlier"},{key:"recentUnits",label:"Recently"},{key:"changeUnits",label:"Change",render:(v)=>`${num(v)} units`}]),notes[3])}</div>`+
      friendlyPanel("Products That May Need Restocking","Current stock compared with the recent selling pace.",table(restock,[{key:"name",label:"Product"},{key:"stock",label:"In stock"},{key:"threshold",label:"Low at"},{key:"expectedUnits",label:"May need"},{key:"daysCover",label:"Days left",render:(v)=>v===null||v===undefined?"—":`${num(v)} days`},{key:"reason",label:"Why"}]),notes[4],true)+
      friendlyPanel("Expected Inventory Demand","Estimated units needed from recent paid sales.",donut(demandEntries,{label:"Expected inventory demand",center:s.demandUnits,centerLabel:"Units needed",hint:"Estimate only. Hover a slice for the exact unit estimate."}),notes[5],true)+
      recommendationCards(report.recommendations)+
      friendlyPanel("How we made these estimates",report.method?.headline||"Simple, transparent method.",methodPanel(report.method?.points),"No accuracy percentage is shown because future sales are never certain. Every number above is an estimate from recorded shop activity.",true);
    A().html("#report-content",html);setReportActions(true);
  }

  function render(){
    const s=report.summary||{},r=report.rows||[],series=report.series||[],charts=report.charts||{},breakdowns=report.breakdowns||{};let html="";
    if(type==="overview"){
      const statusEntries=(charts.orderStatus||[]).map((row)=>({label:String(row.status||"Unknown"),value:val(row.count)}));
      html=stats([["Revenue",money(s.revenue),"Paid delivered or completed orders","currency-exchange"],["Total orders",num(s.totalOrders),"Orders created in this period","receipt"],["Completed orders",num(s.completedOrders),"Delivered or completed status","check2-circle"],["Pending orders",num(s.pendingOrders),"Awaiting confirmation","hourglass-split"],["Cancelled orders",num(s.cancelledOrders),"Cancelled orders are excluded from revenue","x-circle"],["Customers",num(s.customers),"Registered customer accounts","people"],["New customers",num(s.newCustomers),"Registered in this period","person-plus"],["Website visitors",num(s.visitors),"Unique browser IDs","globe2"],["Products viewed",num(s.productViews),"Unique visitors who viewed details","eye"],["Added to cart",num(s.cartAdds),"Unique visitors with successful additions","cart-plus"],["Completed purchases",num(s.trackedPurchases),"Unique visitors linked to completed orders","bag-check"],["Overall conversion",pct(s.conversionRate),"Converted visitors ÷ unique visitors","funnel"]])+
        `<div class="reports-panels-2">${panel("Revenue distribution","How verified paid sales are spread across the dates in this period. This is a snapshot by date, not a running total.",donut(intervalSeries(series,"revenue"),{label:"Revenue distribution by interval",center:s.revenue,centerLabel:"Total revenue",centerFormat:chartMoney,format:chartMoney}))}${panel("Order distribution","How paid completed orders are spread across the dates in this period. This is a snapshot by date, not a running total.",donut(intervalSeries(series,"orders"),{label:"Order distribution by interval",center:s.orders,centerLabel:"Paid orders"}))}</div>`+
        `<div class="reports-panels-2">${panel("Website traffic","Unique visitors split into first-time and returning visitors.",donut([{label:"New visitors",value:val(s.newVisitors)},{label:"Returning visitors",value:val(s.returningVisitors)}],{label:"Website visitor mix",center:s.visitors,centerLabel:"Unique visitors"}))}${panel("Customer growth","When new customer accounts were created in this period.",donut(intervalSeries(charts.customerGrowth,"customers"),{label:"Customer growth distribution",center:s.newCustomers,centerLabel:"New customers"}))}</div>`+
        `${panel("Order status","Where all orders created in this period stand right now.",donut(statusEntries,{label:"Order status distribution",center:s.totalOrders,centerLabel:"Total orders"}),true)}`+
        `${panel("Order fulfillment","Current order statuses in the selected period",table(charts.orderStatus||[],[{key:"status",label:"Status"},{key:"count",label:"Orders"}]),true)}`;
    } else if(type==="funnel"){
      if(s.available===false)html=unavailable();else html=stats([["Website visitors",num(s.visitors),"Unique visitors with website visits","globe2"],["Completed orders",num(s.completed),"Unique visitors linked to paid completed orders","bag-check"],["Overall conversion",pct(s.overallConversion),"Converted visitors ÷ website visitors","funnel"],["Largest drop-off",C().escape(s.biggestDropOff||"None"),`${num(s.biggestDropOffCount)} visitor journeys`,"arrow-down"]])+funnelPanel(r);
    } else if(type==="traffic"){
      html=s.available===false?unavailable():stats([["Website visits",num(s.visits),"Tracked page visits","eye"],["Unique visitors",num(s.visitors),"Distinct browser IDs","people"],["New visitors",num(s.newVisitors),"First seen in this period","person-plus"],["Returning visitors",num(s.returningVisitors),"Seen before this period","arrow-repeat"]])+
        `<div class="reports-panels-2">${panel("Visitor mix","First-time versus returning unique visitors.",donut([{label:"New visitors",value:val(s.newVisitors)},{label:"Returning visitors",value:val(s.returningVisitors)}],{label:"Visitor mix",center:s.visitors,centerLabel:"Unique visitors"}))}${panel("Visitor distribution","Unique visitors grouped by day, week, or month.",donut(intervalSeries(series,"visitors"),{label:"Visitor distribution by interval",center:s.visitors,centerLabel:"Unique visitors"}))}</div>`+
        `${panel("Page visits","Most viewed pages in the period",table(r,[{key:"page",label:"Page"},{key:"visits",label:"Visits"},{key:"visitors",label:"Unique visitors"}]),true)}`;
    } else if(type==="sales"){
      html=stats([["Revenue",money(s.revenue),"Paid delivered or completed orders","currency-exchange"],["Completed sales",num(s.orders),"Orders with verified paid status","receipt"],["Average order value",money(s.average),"Revenue ÷ eligible completed orders","calculator"]])+
        `<div class="reports-panels-2">${panel("Revenue distribution","How verified paid sales are spread across the dates in this period. This is a snapshot by date, not a running total.",donut(intervalSeries(series,"revenue"),{label:"Revenue distribution by interval",center:s.revenue,centerLabel:"Total revenue",centerFormat:chartMoney,format:chartMoney}))}${panel("Order distribution","How eligible paid orders are spread across the dates in this period. This is a snapshot by date, not a running total.",donut(intervalSeries(series,"orders"),{label:"Order distribution by interval",center:s.orders,centerLabel:"Paid orders"}))}</div>`+
        `<div class="reports-panels-2">${panel("Revenue by product","Product revenue from eligible completed sales",table(breakdowns.products||[],[{key:"name",label:"Product"},{key:"quantity",label:"Quantity sold"},{key:"revenue",label:"Revenue"}]))}${panel("Revenue by category","Category totals from eligible completed sales",table(breakdowns.categories||[],[{key:"category",label:"Category"},{key:"revenue",label:"Revenue"}]))}</div>`+
        `<div class="reports-panels-2">${panel("Weekly sales","Weeks begin Monday",table(breakdowns.weekly||[],[{key:"label",label:"Week of"},{key:"orders",label:"Orders"},{key:"revenue",label:"Revenue"}]))}${panel("Monthly and yearly sales","Eligible paid sales by calendar period",table([...(breakdowns.monthly||[]),...(breakdowns.yearly||[]).map(row=>({...row,label:`Year ${row.label}`}))],[{key:"label",label:"Period"},{key:"orders",label:"Orders"},{key:"revenue",label:"Revenue"}]))}</div>`+
        `${panel("Daily or monthly detail","The chart above groups by day for shorter ranges and week or month for longer ranges.",table(series,[{key:"label",label:"Period"},{key:"orders",label:"Orders"},{key:"revenue",label:"Revenue"}]),true)}`;
    } else if(type==="products"){
      const activity=donut([{label:"Product views",value:sum(r,"views")},{label:"Added to cart",value:sum(r,"addedToCart")},{label:"Products sold",value:sum(r,"quantitySold")}],{label:"Product activity distribution",centerLabel:"Tracked actions"});
      const categories=donut((series||[]).map((row)=>({label:String(row.category||"Uncategorized"),value:val(row.revenue),raw:val(row.revenue)})),{label:"Category revenue distribution",center:sum(series,"revenue"),centerLabel:"Category revenue",centerFormat:chartMoney,format:chartMoney});
      html=stats([["Products",num(s.totalProducts),"Active products in catalog","cup-hot"],["Most viewed",C().escape(topProduct(r,"views")),"By product detail views","eye"],["Most added to cart",C().escape(topProduct(r,"addedToCart")),"Successful cart additions","cart-plus"],["Top seller",C().escape(topProduct(r,"quantitySold")),"Ranked by units sold","trophy"],["Least sold",C().escape(leastProduct(r)),"Zero sales appear at the bottom of the table","cup-hot"]])+
        `<div class="reports-panels-2">${panel("Product activity","How many product views, successful cart adds, and units sold were recorded.",activity)}${panel("Category distribution","Paid completed-order revenue by product category.",categories)}</div>`+
        `${panel("Product performance","Views and cart adds come from website events. Sales include only verified paid completed orders.",table(r,[{key:"image",label:"Product",render:(_,row)=>`<div class="reports-product">${row.image?`<img src="${C().escape(row.image)}" alt="">`:""}<span>${C().escape(row.name)}</span></div>`},{key:"category",label:"Category"},{key:"views",label:"Views"},{key:"addedToCart",label:"Added to cart"},{key:"quantitySold",label:"Quantity sold"},{key:"revenue",label:"Revenue"}]),true)}`;
    } else if(type==="customers"){
      const mix=radialStats([{label:"New customers",value:val(s.newCustomers),total:val(s.totalCustomers)},{label:"Returning customers",value:val(s.returningCustomers),total:val(s.totalCustomers)},{label:"Active customers",value:val(s.activeCustomers),total:val(s.totalCustomers)}],{label:"Customer mix rings",format:num,totalLabel:"registered customers"});
        html=stats([["Registered customers",num(s.totalCustomers),"All customer accounts","people"],["New customers",num(s.newCustomers),"Joined during this period","person-plus"],["Active customers",num(s.activeCustomers),"Unique customers who logged in","person-check"],["Placed orders",num(s.placedOrders),"Unique customers who placed an order","receipt"],["Returning customers",num(s.returningCustomers),"Had a previous order before this period","arrow-repeat"],["Completed purchasers",num(s.orderedCustomers),"Customers with a paid completed order","bag-check"],["Email/password sign-ups",num(s.emailSignups),"Registered with an email and password","envelope"],["Abandoned carts","Not available","Historical cart abandonment is not retained","cart-x"]])+
        `<div class="reports-panels-2">${panel("Customer growth","When new customer accounts were created in this period.",donut(intervalSeries(series,"customers"),{label:"Customer growth distribution",center:s.newCustomers,centerLabel:"New customers"}))}${panel("Customer mix","New, returning, and active customers are counted separately; each ring compares one group with all registered customers.",mix)}</div>`;
    } else if(type==="orders"){
      html=stats([["Orders",num(s.orders),"All orders in this period","receipt"],["Paid completed revenue",money(s.revenue),"Delivered or completed orders","currency-exchange"],["Average paid order",money(s.average),"Completed revenue ÷ eligible orders","calculator"]])+
        `<div class="reports-panels-2">${panel("Order distribution","Orders grouped by day, week, or month. This is a snapshot by date, not a running total.",donut(intervalSeries(series,"orders"),{label:"Order distribution by interval",center:s.orders,centerLabel:"Total orders"}))}${panel("Fulfillment distribution","Where orders in this period stand right now.",donut(r.map((row)=>({label:String(row.status||"Unknown"),value:val(row.count)})),{label:"Order status distribution",center:s.orders,centerLabel:"Total orders"}))}</div>`+
        (report.statusFilter?panel("Filtered orders: "+report.statusFilter,"Orders matching the selected status and date range",table(report.filteredOrders||[],[{key:"order_number",label:"Order #"},{key:"status",label:"Status"},{key:"channel",label:"Channel"},{key:"amount",label:"Amount"},{key:"created_at",label:"Created"}]),true):"");
    } else if(type==="inventory"){
      const healthy=Math.max(0,val(s.products)-val(s.lowStock)-val(s.outOfStock));
      html=stats([["Inventory products",num(s.products),"Products with inventory records","boxes"],["Available stock",num(s.availableStock),"Total units on hand","box-seam"],["Low stock",num(s.lowStock),"Above zero and at or below threshold","exclamation-triangle"],["Out of stock",num(s.outOfStock),"Active products with zero stock","x-octagon"],["Inventory value",money(s.inventoryValue),"Current stock × product cost","cash-stack"]])+
        `<div class="reports-panels-2">${panel("Stock health","Product counts by current stock level. Unit totals remain in the summary above.",donut([{label:"Available stock",value:healthy},{label:"Low stock",value:val(s.lowStock)},{label:"Out of stock",value:val(s.outOfStock)}],{label:"Stock health distribution",center:s.products,centerLabel:"Inventory products"}))}${panel("Stock movements","Inventory additions, deductions, and adjustments recorded during this period.",donut(series.map((row)=>({label:String(row.type||"Adjustment"),value:val(row.movements)})),{label:"Stock movement distribution",center:sum(series,"movements"),centerLabel:"Movements"}))}</div>`+
        `${panel("Low and out of stock","Current levels; report does not change inventory",table(r.filter((row)=>Number(row.stock)<=Number(row.threshold)),[{key:"id",label:"Code"},{key:"name",label:"Product"},{key:"stock",label:"Stock"},{key:"threshold",label:"Low-stock threshold"}]))}${panel("Inventory by product","Current inventory level and cost value",table(r,[{key:"id",label:"Code"},{key:"name",label:"Product"},{key:"category",label:"Category"},{key:"stock",label:"Available"},{key:"threshold",label:"Threshold"},{key:"stock_value",label:"Stock value"}]),true)}`;
    } else if(type==="payments"){
      const methodCounts=(r||[]).reduce((acc,row)=>{const key=/gcash/i.test(String(row.method||""))?"GCash payments":"Other payment methods";acc[key]=(acc[key]||0)+val(row.count);return acc;},{});
      html=stats([["Payment records",num(s.totalPayments),"Created in this period","credit-card"],["Successful",num(s.successful),"Verified paid records","check-circle"],["Pending",num(s.pending),"Not counted as successful","hourglass-split"],["Failed",num(s.failed),"Payment attempts that failed","x-circle"],["Refunded",num(s.refunded),"Refund status records","arrow-counterclockwise"]])+
        `<div class="reports-panels-2">${panel("Payment status","Payment records by verified status.",donut([{label:"Successful payments",value:val(s.successful)},{label:"Pending payments",value:val(s.pending)},{label:"Failed payments",value:val(s.failed)},{label:"Refunded payments",value:val(s.refunded)}],{label:"Payment status distribution",center:s.totalPayments,centerLabel:"Payment records"}))}${panel("Payment methods","GCash compared with all other payment methods.",donut(Object.entries(methodCounts).map(([label,value])=>({label,value})),{label:"Payment method distribution",center:s.totalPayments,centerLabel:"Payment records"}))}</div>`+
        `${panel("Paid amount distribution","Verified paid amounts grouped by date. This is a snapshot by date, not a running total.",donut(intervalSeries(series,"amount"),{label:"Paid amount distribution",center:sum(series,"amount"),centerLabel:"Paid amount",centerFormat:chartMoney,format:chartMoney}),true)}`+
        `${panel("Methods and statuses","Distribution using actual payment records",table(r,[{key:"method",label:"Method"},{key:"status",label:"Status"},{key:"count",label:"Payments"},{key:"amount",label:"Amount"}]),true)}`;
    } else html=panel(META[type][0],META[type][1],table(r,r.length?Object.keys(r[0]).map(key=>({key,label:key.replace(/([A-Z])/g," $1").replace(/_/g," ")})).map((col)=>({...col,render:undefined})):[]),true);
    A().html("#report-content",html);setReportActions(true);
  }
  function unavailable(){return '<div class="reports-unavailable">Website event analytics are not installed yet. Apply <code>database/migrations/analytics_reports.sql</code>, then new website activity will appear. Older visits cannot be reconstructed.</div>';}
  function topProduct(rows,key){const row=rows.slice().sort((a,b)=>(Number(b[key])||0)-(Number(a[key])||0))[0];return row&&Number(row[key])>0?row.name:"—";}
  function leastProduct(rows){if(!rows.some(row=>Number(row.quantitySold)>0))return "—";return rows.slice().sort((a,b)=>(Number(a.quantitySold)||0)-(Number(b.quantitySold)||0))[0]?.name||"—";}

  function exportReport(){
    if(!report)return;
    const label=report.label||META[type]?.[0]||"Report";
    const rows=[["View",report.viewLabel||(view==="predictive"?"Predictive view — estimated data":"Descriptive view — actual data")],["Report",label],["Period",`${day(report.from)} – ${day(report.to)}`],["Generated",new Date().toISOString()],...(report.statusFilter?[["Status filter",report.statusFilter]]:[]),["Metric","Value"],...Object.entries(report.summary||{}).map(([k,v])=>[k,v])];
    const addSection=(title,data)=>{if(!data?.length)return;const keys=Object.keys(data[0]);rows.push([],[title],keys);data.forEach(row=>rows.push(keys.map(k=>row[k]??"")));};
    addSection("Report details",report.rows);if(report.filteredOrders?.length)addSection(`Filtered orders (${report.statusFilter})`,report.filteredOrders);
    addSection("Trend and forecast series",report.series);Object.entries(report.breakdowns||{}).forEach(([title,data])=>addSection(title,data));Object.entries(report.charts||{}).forEach(([title,data])=>addSection(title,data));
    if(report.method?.points?.length){rows.push([],["Forecast method"],["Explanation"]);report.method.points.forEach((point)=>rows.push([point]));}
    if(report.recommendations?.length)addSection("Helpful next steps",report.recommendations.map((text)=>({text})));
    if(report.notes?.length){rows.push([],["Plain-language notes"],["Explanation"]);report.notes.forEach((note)=>rows.push([note]));}
    U().downloadCsv(`trippers-${report.type||type}-${day(report.from)}-${day(report.to)}.csv`,rows);
  }
  function printTable(data){if(!data?.length)return "";const keys=Object.keys(data[0]);return `<table><thead><tr>${keys.map(k=>`<th>${C().escape(k)}</th>`).join("")}</tr></thead><tbody>${data.map(row=>`<tr>${keys.map(k=>`<td>${C().escape(String(row[k]??""))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;}
  function printReport(){
    if(!report)return;
    const s=report.summary||{},label=report.label||META[type]?.[0]||"Report";
    const summary=Object.entries(s).map(([key,value])=>`<p>${C().escape(key)}: <strong>${C().escape(String(value??""))}</strong></p>`).join("");
    let details=report.rows?.length?`<h2>Report details</h2>${printTable(report.rows)}`:"";
    if(report.filteredOrders?.length)details+=`<h2>Filtered orders (${C().escape(report.statusFilter)})</h2>${printTable(report.filteredOrders)}`;
    if(report.series?.length&&JSON.stringify(report.series)!==JSON.stringify(report.rows))details+=`<h2>Trend and forecast series</h2>${printTable(report.series)}`;
    for(const [title,data] of Object.entries(report.breakdowns||{}))if(data.length)details+=`<h2>${C().escape(title)}</h2>${printTable(data)}`;
    for(const [title,data] of Object.entries(report.charts||{}))if(data.length)details+=`<h2>${C().escape(title)}</h2>${printTable(data)}`;
    if(report.method?.points?.length)details+=`<h2>How estimates were made</h2><ul>${report.method.points.map((point)=>`<li>${C().escape(point)}</li>`).join("")}</ul>`;
    if(report.recommendations?.length)details+=`<h2>Helpful next steps</h2><ul>${report.recommendations.map((text)=>`<li>${C().escape(text)}</li>`).join("")}</ul>`;
    if(report.notes?.length)details+=`<h2>Plain-language notes</h2><ul>${report.notes.map((note)=>`<li>${C().escape(note)}</li>`).join("")}</ul>`;
    U().print(`Trippers Coffee ${label}`,`<div class="print-brand"><div><h1>TRIPPERS COFFEE</h1><p>${C().escape(label)}</p></div><div><strong>Generated ${C().date(new Date())}</strong></div></div><p>View: <strong>${C().escape(report.viewLabel||"")}</strong></p><p>Reporting period: <strong>${C().escape(day(report.from))} – ${C().escape(day(report.to))}</strong></p>${report.statusFilter?`<p>Status filter: <strong>${C().escape(report.statusFilter)}</strong></p>`:""}<div class="print-grid">${summary}</div>${details}`);
  }
})();
